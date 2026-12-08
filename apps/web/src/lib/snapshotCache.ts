/**
 * One value shared by every request, for the server's cached public snapshots (/souls/data,
 * /burn/data). Stale-while-revalidate: once a value exists it is always answered at once, and a
 * value older than `ttlMs` is refreshed in the background, so only the very first request ever
 * waits for a load. Concurrent loads are shared, and a failed refresh keeps the last good value.
 */
export function createSnapshotCache<T>(load: () => Promise<T>, ttlMs: number, clock: () => number = Date.now) {
  let value: T | null = null;
  let expires = 0;
  let inFlight: Promise<T> | null = null;

  function refresh(): Promise<T> {
    inFlight ??= load()
      .then((fresh) => {
        value = fresh;
        expires = clock() + ttlMs;
        return fresh;
      })
      .catch((err) => {
        if (value !== null) return value;
        throw err;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  return async function get(): Promise<T> {
    if (value === null) return refresh();
    if (clock() >= expires) void refresh();
    return value;
  };
}
