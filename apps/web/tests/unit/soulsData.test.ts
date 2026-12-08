// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { parseEther } from 'viem';
import {
  CHART_WEEKS,
  LEADERBOARD_SIZE,
  MAX_CLAIM_PAGES,
  buildSnapshot,
  createSnapshotCache,
  explorerClaimsFetcher,
  loadClaims,
  type ClaimsFetcher,
  type SoulsReader,
  type SoulsSnapshot,
} from '@/lib/soulsData';

const NOW = 1_800_000_000;
const DAY = 86_400;
const wbt = (n: string) => parseEther(n);

function reader(over: Partial<SoulsReader> = {}): SoulsReader {
  return {
    lastSoulId: async () => 22_058n,
    holdEntries: async () => [
      { soulId: 7n, hold: wbt('9') },
      { soulId: 1337n, hold: wbt('200') },
      { soulId: 42n, hold: wbt('5000') },
    ],
    rewards: async (ids) => ids.map((id) => id * 10n),
    ratesAt: async () => Array.from({ length: 13 }, (_, l) => (l === 0 ? 0n : 1_053_578_705n + BigInt(l))),
    poolBalance: async () => wbt('671986'),
    ...over,
  };
}

const claimLog = (soulId: number, amount: string, at: number) => ({
  transaction_hash: `0x${soulId.toString(16).padStart(64, '0')}`,
  block_timestamp: new Date(at * 1000).toISOString(),
  decoded: {
    method_call: 'Claimed(uint256 indexed soulId, uint256 amount)',
    parameters: [
      { name: 'soulId', value: String(soulId) },
      { name: 'amount', value: wbt(amount).toString() },
    ],
  },
});

/** Pages of claims, newest first; `end` = the explorer has no older history. */
function pages(list: Array<Array<ReturnType<typeof claimLog>>>, end = true): ClaimsFetcher {
  return async (cursor) => {
    const i = cursor ? Number(cursor.page) : 0;
    const last = i === list.length - 1;
    return { items: list[i] ?? [], next: last && end ? null : { page: i + 1 } };
  };
}

describe('buildSnapshot', () => {
  it('sums souls, earners, hold and the pool, and ranks holders with their unclaimed reward', async () => {
    const snap = await buildSnapshot(reader(), pages([[claimLog(677, '1.5', NOW - DAY)]]), NOW);
    expect(snap.totals).toEqual({
      souls: '22058',
      earning: 2,
      totalHold: wbt('5209').toString(),
      pool: wbt('671986').toString(),
    });
    expect(snap.leaderboard).toEqual([
      { rank: 1, soulId: '42', hold: wbt('5000').toString(), level: 4, unclaimed: '420' },
      { rank: 2, soulId: '1337', hold: wbt('200').toString(), level: 2, unclaimed: '13370' },
      { rank: 3, soulId: '7', hold: wbt('9').toString(), level: 0, unclaimed: '70' },
    ]);
  });

  it('lists every level with its hold range and current rate', async () => {
    const snap = await buildSnapshot(reader(), pages([[]]), NOW);
    expect(snap.rates).toHaveLength(13);
    expect(snap.rates![1]).toEqual({ level: 1, min: wbt('10').toString(), max: wbt('200').toString(), percent: '1053578706' });
    expect(snap.rates![12]!.max).toBeNull();
  });

  it(`keeps the top ${LEADERBOARD_SIZE} holders only`, async () => {
    const many = Array.from({ length: LEADERBOARD_SIZE + 30 }, (_, i) => ({ soulId: BigInt(i + 1), hold: wbt(String(i + 10)) }));
    const snap = await buildSnapshot(reader({ holdEntries: async () => many }), pages([[]]), NOW);
    expect(snap.leaderboard).toHaveLength(LEADERBOARD_SIZE);
    expect(snap.leaderboard![0]!.soulId).toBe(String(LEADERBOARD_SIZE + 30));
  });

  it('shows the leaderboard without rewards when the reward reads fail', async () => {
    const snap = await buildSnapshot(reader({ rewards: async () => Promise.reject(new Error('rpc')) }), pages([[]]), NOW);
    expect(snap.leaderboard!.map((e) => e.unclaimed)).toEqual([null, null, null]);
  });

  it('drops only the sections whose source failed', async () => {
    const noHolders = await buildSnapshot(reader({ holdEntries: async () => Promise.reject(new Error('rpc')) }), pages([[]]), NOW);
    expect(noHolders.totals).toBeNull();
    expect(noHolders.leaderboard).toBeNull();
    expect(noHolders.rates).not.toBeNull();
    expect(noHolders.recentClaims).toEqual([]);

    const noExplorer = await buildSnapshot(reader(), async () => Promise.reject(new Error('502')), NOW);
    expect(noExplorer.recentClaims).toBeNull();
    expect(noExplorer.weekly).toBeNull();
    expect(noExplorer.claimed30d).toBeNull();
    expect(noExplorer.totals).not.toBeNull();
  });

  it('charts only weeks the explorer has history for, and totals 30 days only when it has them all', async () => {
    // History starts 20 days ago: weeks before it are unknown, not empty.
    const snap = await buildSnapshot(reader(), pages([[claimLog(1, '2', NOW - DAY), claimLog(2, '3', NOW - 20 * DAY)]]), NOW);
    expect(snap.weekly!.length).toBe(3);
    expect(snap.weekly!.at(-1)).toMatchObject({ total: wbt('2').toString(), count: 1 });
    expect(snap.claimed30d).toBeNull();

    // History reaches past the window: all weeks show, and the 30-day total counts.
    const full = await buildSnapshot(
      reader(),
      pages([[claimLog(1, '2', NOW - DAY)], [claimLog(2, '3', NOW - 40 * DAY)], [claimLog(3, '4', NOW - 100 * DAY)]]),
      NOW,
    );
    expect(full.weekly).toHaveLength(CHART_WEEKS);
    expect(full.claimed30d).toBe(wbt('2').toString());
  });

  it('shows at most the 20 newest claims', async () => {
    const twentyFive = Array.from({ length: 25 }, (_, i) => claimLog(i + 1, '1', NOW - i * 60));
    const snap = await buildSnapshot(reader(), pages([twentyFive]), NOW);
    expect(snap.recentClaims).toHaveLength(20);
    expect(snap.recentClaims![0]!.soulId).toBe('1');
  });
});

describe('loadClaims', () => {
  it('pages back until a claim is older than the window', async () => {
    const fetchPage = vi.fn(pages([[claimLog(1, '1', NOW - DAY)], [claimLog(2, '1', NOW - 90 * DAY)], [claimLog(3, '1', NOW - 200 * DAY)]], false));
    const { claims, historyStart } = await loadClaims(fetchPage, NOW - 84 * DAY);
    expect(claims.map((c) => c.soulId)).toEqual([1n, 2n]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage).toHaveBeenLastCalledWith({ page: 1 });
    expect(historyStart).toBeNull();
  });

  it('marks where history starts when the explorer runs out first', async () => {
    const { historyStart } = await loadClaims(pages([[claimLog(1, '1', NOW - DAY), claimLog(2, '1', NOW - 5 * DAY)]]), NOW - 84 * DAY);
    expect(historyStart).toBe(NOW - 5 * DAY);
  });

  it(`gives up after ${MAX_CLAIM_PAGES} pages`, async () => {
    const endless: ClaimsFetcher = vi.fn(async (cursor) => ({ items: [claimLog(1, '1', NOW - DAY)], next: { page: Number(cursor?.page ?? 0) + 1 } }));
    await loadClaims(endless, NOW - 84 * DAY);
    expect(endless).toHaveBeenCalledTimes(MAX_CLAIM_PAGES);
  });
});

describe('createSnapshotCache', () => {
  const snap = (n: number) => ({ updatedAt: n }) as SoulsSnapshot;

  it('serves one snapshot for the TTL, then loads a fresh one', async () => {
    let t = 0;
    let n = 0;
    const load = vi.fn(async () => snap(++n));
    const get = createSnapshotCache(load, 1000, () => t);
    expect((await get()).updatedAt).toBe(1);
    t = 999;
    expect((await get()).updatedAt).toBe(1);
    t = 1000;
    expect((await get()).updatedAt).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('makes concurrent requests share one load', async () => {
    const load = vi.fn(async () => snap(1));
    const get = createSnapshotCache(load, 1000, () => 0);
    await Promise.all([get(), get(), get()]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps serving the last good snapshot when a reload fails, and fails only with none', async () => {
    let t = 0;
    const load = vi.fn<() => Promise<SoulsSnapshot>>().mockResolvedValueOnce(snap(1)).mockRejectedValue(new Error('down'));
    const get = createSnapshotCache(load, 10, () => t);
    await get();
    t = 50;
    expect((await get()).updatedAt).toBe(1);

    const empty = createSnapshotCache(async () => Promise.reject(new Error('down')), 10, () => 0);
    await expect(empty()).rejects.toThrow('down');
  });
});

describe('explorerClaimsFetcher', () => {
  it('asks the SoulDrop logs endpoint, carrying the cursor, and returns the next one', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ items: [1], next_page_params: { index: 0, block_number: 54188852 } }), { status: 200 }),
    );
    const page = await explorerClaimsFetcher(fetchImpl as unknown as typeof fetch)({ index: 3, block_number: 99 });
    const url = (fetchImpl.mock.calls as unknown as Array<[URL]>)[0]![0];
    expect(url.pathname).toBe('/api/v2/addresses/0x0000000000000000000000000000000000001001/logs');
    expect(url.searchParams.get('block_number')).toBe('99');
    expect(page).toEqual({ items: [1], next: { index: 0, block_number: 54188852 } });
  });

  it('fails on an error status rather than reading it as no claims', async () => {
    const fetchImpl = vi.fn(async () => new Response('bad gateway', { status: 502 }));
    await expect(explorerClaimsFetcher(fetchImpl as unknown as typeof fetch)(null)).rejects.toThrow('502');
  });
});
