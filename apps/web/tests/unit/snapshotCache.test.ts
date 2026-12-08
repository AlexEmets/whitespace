import { describe, expect, it, vi } from 'vitest';
import { createSnapshotCache } from '@/lib/snapshotCache';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createSnapshotCache', () => {
  it('loads once, then answers from the cache for the TTL', async () => {
    let n = 0;
    const load = vi.fn(async () => ++n);
    const get = createSnapshotCache(load, 1000, () => 0);
    expect(await get()).toBe(1);
    expect(await get()).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('answers a stale value at once and refreshes it in the background', async () => {
    let t = 0;
    let n = 0;
    let release!: () => void;
    const load = vi.fn(() => (n === 0 ? Promise.resolve(++n) : new Promise<number>((r) => (release = () => r(++n)))));
    const get = createSnapshotCache(load, 1000, () => t);
    await get();
    t = 1000;
    expect(await get()).toBe(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(await get()).toBe(1);
    expect(load).toHaveBeenCalledTimes(2);
    release();
    await tick();
    expect(await get()).toBe(2);
  });

  it('makes concurrent first requests share one load', async () => {
    const load = vi.fn(async () => 1);
    const get = createSnapshotCache(load, 1000, () => 0);
    await Promise.all([get(), get(), get()]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good value when a refresh fails, and fails only with none', async () => {
    let t = 0;
    const load = vi.fn<() => Promise<number>>().mockResolvedValueOnce(1).mockRejectedValue(new Error('down'));
    const get = createSnapshotCache(load, 10, () => t);
    await get();
    t = 50;
    expect(await get()).toBe(1);
    await tick();
    expect(await get()).toBe(1);

    const empty = createSnapshotCache(async () => Promise.reject(new Error('down')), 10, () => 0);
    await expect(empty()).rejects.toThrow('down');
  });
});
