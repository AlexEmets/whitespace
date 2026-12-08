import { createPublicClient, http, type PublicClient } from 'viem';
import { whitechainMainnet1875 } from './chain';
import {
  CHART_WEEKS,
  HOLD_AMOUNT_ATTRIBUTE,
  MAX_LEVEL,
  SOULDROP_ABI,
  SOULDROP_ADDRESS,
  SOULS_EXPLORER,
  SOUL_ATTRIBUTES_ABI,
  SOUL_ATTRIBUTES_ADDRESS,
  SOUL_REGISTRY_ABI,
  SOUL_REGISTRY_ADDRESS,
  decodeHoldValue,
  levelFromAmount,
  levelRange,
  parseExplorerClaims,
  summarizeHolders,
  weeklyClaimTotals,
  type HoldEntry,
  type SoulClaim,
} from './souls';

/**
 * The public half of /souls: totals, rates, the holder leaderboard and recent claims, built on
 * the server from Whitechain mainnet and the explorer and cached, so every visitor shares one
 * set of reads instead of each sending a thousand calls to the public RPC.
 *
 * Every section is built on its own and is null when its source failed: a slow explorer leaves
 * the claims chart empty, not the page. Amounts travel as wei strings (JSON has no bigint).
 */

export const LEADERBOARD_SIZE = 100;
export { CHART_WEEKS };
/** Explorer pages of 50 claims read at most for the chart window, a guard against a runaway. */
export const MAX_CLAIM_PAGES = 40;
export const SNAPSHOT_TTL_MS = 10 * 60_000;

export type SoulsSnapshot = {
  updatedAt: number;
  totals: { souls: string; earning: number; totalHold: string; pool: string } | null;
  rates: Array<{ level: number; min: string; max: string | null; percent: string }> | null;
  leaderboard: Array<{ rank: number; soulId: string; hold: string; level: number; unclaimed: string | null }> | null;
  recentClaims: Array<{ soulId: string; amount: string; at: number; txHash: string }> | null;
  weekly: Array<{ start: number; total: string; count: number }> | null;
  claimed30d: string | null;
};

/** The chain reads the snapshot needs, behind an interface so tests can stand in for the RPC. */
export type SoulsReader = {
  lastSoulId(): Promise<bigint>;
  holdEntries(): Promise<HoldEntry[]>;
  rewards(soulIds: bigint[]): Promise<Array<bigint | null>>;
  ratesAt(now: bigint): Promise<bigint[]>;
  poolBalance(): Promise<bigint>;
};

export type ClaimsPage = { items: unknown; next: Record<string, string | number> | null };
export type ClaimsFetcher = (cursor: Record<string, string | number> | null) => Promise<ClaimsPage>;

async function section<T>(build: () => Promise<T>): Promise<T | null> {
  try {
    return await build();
  } catch {
    return null;
  }
}

/**
 * Claims newest first, paging back until the chart window is covered. `historyStart` is the
 * oldest claim when the explorer ran out of history before the window did — the explorer's
 * record begins at Whitechain's move to L2, and weeks before that are unknown, not empty.
 */
export async function loadClaims(fetchPage: ClaimsFetcher, since: number): Promise<{ claims: SoulClaim[]; historyStart: number | null }> {
  const claims: SoulClaim[] = [];
  let cursor: Record<string, string | number> | null = null;
  for (let page = 0; page < MAX_CLAIM_PAGES; page++) {
    const { items, next } = await fetchPage(cursor);
    const batch = parseExplorerClaims(items);
    claims.push(...batch);
    const oldest = batch.at(-1);
    if (oldest && oldest.at < since) return { claims, historyStart: null };
    if (!next || !oldest) return { claims, historyStart: claims.at(-1)?.at ?? null };
    cursor = next;
  }
  return { claims, historyStart: null };
}

export async function buildSnapshot(reader: SoulsReader, fetchPage: ClaimsFetcher, now: number): Promise<SoulsSnapshot> {
  const holders = section(() => reader.holdEntries().then(summarizeHolders));

  const totals = section(async () => {
    const [souls, summary, pool] = await Promise.all([reader.lastSoulId(), holders, reader.poolBalance()]);
    if (!summary) throw new Error('no holders');
    return { souls: souls.toString(), earning: summary.earning, totalHold: summary.totalHold.toString(), pool: pool.toString() };
  });

  const rates = section(async () => {
    const percents = await reader.ratesAt(BigInt(now));
    return percents.map((percent, level) => {
      const { min, max } = levelRange(level);
      return { level, min: min.toString(), max: max === null ? null : max.toString(), percent: percent.toString() };
    });
  });

  const leaderboard = section(async () => {
    const summary = await holders;
    if (!summary) throw new Error('no holders');
    const top = summary.ranked.slice(0, LEADERBOARD_SIZE);
    const rewards = await reader.rewards(top.map((e) => e.soulId)).catch(() => top.map(() => null));
    return top.map((e, i) => ({
      rank: i + 1,
      soulId: e.soulId.toString(),
      hold: e.hold.toString(),
      level: levelFromAmount(e.hold),
      unclaimed: rewards[i] == null ? null : rewards[i]!.toString(),
    }));
  });

  const since = now - CHART_WEEKS * 7 * 86_400;
  const claims = section(() => loadClaims(fetchPage, since));

  const [t, r, l, loaded] = await Promise.all([totals, rates, leaderboard, claims]);
  const c = loaded?.claims ?? null;
  const WEEK = 7 * 86_400;
  return {
    updatedAt: now,
    totals: t,
    rates: r,
    leaderboard: l,
    recentClaims: c ? c.slice(0, 20).map((x) => ({ soulId: x.soulId.toString(), amount: x.amount.toString(), at: x.at, txHash: x.txHash })) : null,
    weekly: c
      ? weeklyClaimTotals(c, now, CHART_WEEKS)
          .filter((w) => loaded!.historyStart === null || w.start + WEEK > loaded!.historyStart)
          .map((w) => ({ start: w.start, total: w.total.toString(), count: w.count }))
      : null,
    // Only a full 30 days of history makes a 30-day total; a shorter record would understate it.
    claimed30d:
      c && (loaded!.historyStart === null || loaded!.historyStart <= now - 30 * 86_400)
        ? c.filter((x) => x.at > now - 30 * 86_400).reduce((sum, x) => sum + x.amount, 0n).toString()
        : null,
  };
}

/**
 * One snapshot shared for `ttlMs`; concurrent requests wait on the same load. A load that fails
 * outright keeps serving the last good snapshot rather than an error.
 */
export function createSnapshotCache(load: () => Promise<SoulsSnapshot>, ttlMs: number, clock: () => number = Date.now) {
  let value: SoulsSnapshot | null = null;
  let expires = 0;
  let inFlight: Promise<SoulsSnapshot> | null = null;
  return async function get(): Promise<SoulsSnapshot> {
    if (value && clock() < expires) return value;
    inFlight ??= load()
      .then((fresh) => {
        value = fresh;
        expires = clock() + ttlMs;
        return fresh;
      })
      .catch((err) => {
        if (value) return value;
        throw err;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
}

/** The reader against a real client. Reads batch through Multicall3, which mainnet 1875 has. */
export function viemSoulsReader(client: PublicClient): SoulsReader {
  return {
    lastSoulId: () => client.readContract({ address: SOUL_REGISTRY_ADDRESS, abi: SOUL_REGISTRY_ABI, functionName: 'lastSoulId' }),
    async holdEntries() {
      const count = await client.readContract({
        address: SOUL_ATTRIBUTES_ADDRESS,
        abi: SOUL_ATTRIBUTES_ABI,
        functionName: 'soulsCountByAttribute',
        args: [HOLD_AMOUNT_ATTRIBUTE],
      });
      const results = await client.multicall({
        allowFailure: false,
        batchSize: 4096,
        contracts: Array.from({ length: Number(count) }, (_, i) => ({
          address: SOUL_ATTRIBUTES_ADDRESS,
          abi: SOUL_ATTRIBUTES_ABI,
          functionName: 'soulAndValueByAttributeAtIndex' as const,
          args: [HOLD_AMOUNT_ATTRIBUTE, BigInt(i)] as const,
        })),
      });
      return results.map(([soulId, value]) => ({ soulId, hold: decodeHoldValue(value) }));
    },
    async rewards(soulIds) {
      const results = await client.multicall({
        allowFailure: true,
        contracts: soulIds.map((id) => ({ address: SOULDROP_ADDRESS, abi: SOULDROP_ABI, functionName: 'getSoulReward' as const, args: [id] as const })),
      });
      return results.map((r) => (r.status === 'success' ? r.result : null));
    },
    async ratesAt(now) {
      return client.multicall({
        allowFailure: false,
        contracts: Array.from({ length: MAX_LEVEL + 1 }, (_, level) => ({
          address: SOULDROP_ADDRESS,
          abi: SOULDROP_ABI,
          functionName: 'percentByHoldLevelAt' as const,
          args: [level, now] as const,
        })),
      });
    },
    poolBalance: () => client.getBalance({ address: SOULDROP_ADDRESS }),
  };
}

/** The explorer's address-logs API for the SoulDrop contract, newest first, 50 a page. */
export function explorerClaimsFetcher(fetchImpl: typeof fetch = fetch): ClaimsFetcher {
  return async (cursor) => {
    const url = new URL(`${SOULS_EXPLORER}/api/v2/addresses/${SOULDROP_ADDRESS}/logs`);
    for (const [k, v] of Object.entries(cursor ?? {})) url.searchParams.set(k, String(v));
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(8_000), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`explorer ${res.status}`);
    const body = (await res.json()) as { items?: unknown; next_page_params?: Record<string, string | number> | null };
    return { items: body.items ?? [], next: body.next_page_params ?? null };
  };
}

const client = createPublicClient({ chain: whitechainMainnet1875, transport: http() }) as PublicClient;

/** The process-wide snapshot behind GET /souls/data. */
export const getSoulsSnapshot = createSnapshotCache(
  () => buildSnapshot(viemSoulsReader(client), explorerClaimsFetcher(), Math.floor(Date.now() / 1000)),
  SNAPSHOT_TTL_MS,
);
