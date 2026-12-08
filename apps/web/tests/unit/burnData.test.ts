// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_BURN_PAGES,
  PRICE_WINDOW_DAYS,
  blockscoutBurnFetcher,
  buildBurnSnapshot,
  loadBurns,
  loadPrices,
  parseCandles,
  whitebitCandleFetcher,
  type BurnFetcher,
  type CandleFetcher,
} from '@/lib/burnData';

const ZERO = '0x0000000000000000000000000000000000000000';
const BURNER = '0xd77d461d51d356569ee281795Afd5eb62e2e8f0c';
const transfer = (n: number, at: string, value: string, from = BURNER, to = ZERO) => ({
  timestamp: at,
  transaction_hash: `0x${n.toString(16).padStart(64, '0')}`,
  from: { hash: from },
  to: { hash: to },
  total: { value, decimals: '8' },
});

const pages = (list: unknown[][]): BurnFetcher => async (cursor) => {
  const i = cursor ? Number(cursor.page) : 0;
  return { items: list[i] ?? [], next: i < list.length - 1 ? { page: i + 1 } : null };
};

describe('loadBurns', () => {
  it('reads every page until the explorer has no more', async () => {
    const fetchPage = vi.fn(pages([[transfer(1, '2026-11-30T12:25:23Z', '100')], [transfer(2, '2022-08-30T09:32:26Z', '200')]]));
    const burns = await loadBurns(fetchPage);
    expect(burns.map((b) => b.amount)).toEqual([100n, 200n]);
    expect(fetchPage).toHaveBeenLastCalledWith({ page: 1 });
  });

  it('retries a page that fails once, and gives up on one that fails twice', async () => {
    const flaky = vi.fn<BurnFetcher>().mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({ items: [transfer(1, '2026-11-30T12:25:23Z', '5')], next: null });
    expect((await loadBurns(flaky)).map((b) => b.amount)).toEqual([5n]);
    expect(flaky).toHaveBeenCalledTimes(2);

    const down = vi.fn<BurnFetcher>().mockRejectedValue(new Error('timeout'));
    await expect(loadBurns(down)).rejects.toThrow('timeout');
    expect(down).toHaveBeenCalledTimes(2);
  });

  it(`stops after ${MAX_BURN_PAGES} pages`, async () => {
    const endless: BurnFetcher = vi.fn(async (c) => ({ items: [], next: { page: Number(c?.page ?? 0) + 1 } }));
    await loadBurns(endless);
    expect(endless).toHaveBeenCalledTimes(MAX_BURN_PAGES);
  });
});

describe('buildBurnSnapshot', () => {
  it('lists burns newest first as strings, and names the one wallet they come from', async () => {
    const snap = await buildBurnSnapshot(
      pages([[transfer(2, '2022-08-30T09:32:26Z', '97384100000000'), transfer(1, '2026-11-30T12:25:23Z', '3124400000000')]]),
      1_800_000_000,
    );
    expect(snap.burns).toEqual([
      { at: Date.UTC(2026, 10, 30, 12, 25, 23) / 1000, amount: '3124400000000', txHash: `0x${'1'.padStart(64, '0')}` },
      { at: Date.UTC(2022, 7, 30, 9, 32, 26) / 1000, amount: '97384100000000', txHash: `0x${'2'.padStart(64, '0')}` },
    ]);
    expect(snap.burner).toBe(BURNER);
    expect(snap.updatedAt).toBe(1_800_000_000);
    expect(snap.prices).toBeNull();
    expect(snap.priceNow).toBeNull();
  });

  it('names no single burner when burns come from more than one wallet, and leaves out non-burns', async () => {
    const snap = await buildBurnSnapshot(
      pages([[transfer(1, '2026-11-30T12:25:23Z', '1'), transfer(2, '2026-11-20T12:25:23Z', '1', '0xabc'), transfer(3, '2026-11-10T12:25:23Z', '9', BURNER, '0xdead')]]),
      1,
    );
    expect(snap.burner).toBeNull();
    expect(snap.burns).toHaveLength(2);
  });

  it('fails when the explorer does, so the cache keeps the last good history', async () => {
    await expect(buildBurnSnapshot(async () => Promise.reject(new Error('blockscout 502')), 1)).rejects.toThrow('502');
  });
});

describe('blockscoutBurnFetcher', () => {
  it('asks for WBT transfers to the zero address, carrying the cursor', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ items: [1], next_page_params: { index: 883, block_number: 24033596 } })));
    const page = await blockscoutBurnFetcher(fetchImpl as unknown as typeof fetch)({ index: 5, block_number: 99 });
    const url = (fetchImpl.mock.calls as unknown as Array<[URL]>)[0]![0];
    expect(url.host).toBe('eth.blockscout.com');
    expect(url.pathname).toBe(`/api/v2/addresses/${ZERO}/token-transfers`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      type: 'ERC-20',
      filter: 'to',
      token: '0x925206b8a707096Ed26ae47C84747fE0bb734F59',
      index: '5',
      block_number: '99',
    });
    expect(page).toEqual({ items: [1], next: { index: 883, block_number: 24033596 } });
  });

  it('fails on an error status rather than reading it as no burns', async () => {
    const fetchImpl = vi.fn(async () => new Response('busy', { status: 429 }));
    await expect(blockscoutBurnFetcher(fetchImpl as unknown as typeof fetch)(null)).rejects.toThrow('429');
  });
});

const DAY = 86_400;
const D0 = Date.UTC(2022, 7, 30) / 1000;
// [time, open, close, high, low, volume in WBT, volume in USDT]
const candle = (t: number, close: string, base = '10', quote = '45') => [t, '1', close, '9', '0.5', base, quote];

describe('parseCandles', () => {
  it("prices each UTC day at its volume-weighted average, the close when nothing traded", () => {
    expect(parseCandles([candle(D0, '6.352', '852744.474', '5284888.152983'), candle(D0 + DAY, '6.4', '0', '0')])).toEqual([
      { day: D0, average: 6.1975, close: 6.352 },
      { day: D0 + DAY, average: 6.4, close: 6.4 },
    ]);
  });

  it('skips malformed rows rather than pricing a day at zero', () => {
    expect(parseCandles([candle(D0, 'x'), [D0], null, candle(D0 + 1, '5'), 'junk'])).toEqual([]);
    expect(parseCandles({ result: [] })).toEqual([]);
  });
});

describe('loadPrices', () => {
  it(`reads the days from the first burn to now in windows of ${PRICE_WINDOW_DAYS}, once each`, async () => {
    const now = D0 + (PRICE_WINDOW_DAYS + 5) * DAY + 3600;
    const fetchCandles = vi.fn<CandleFetcher>(async (start, end) => {
      const rows = [];
      // The API's end is inclusive, so a window's last day comes back again as the next one's first.
      for (let t = start; t <= end && t <= now; t += DAY) rows.push(candle(t, String(t === D0 ? 2 : 3), '1', String(t === D0 ? 2 : 3)));
      return rows;
    });
    const prices = await loadPrices(fetchCandles, D0 + 7200, now);
    // WhiteBIT refuses a window that ends in the future, so the last one ends now.
    expect(fetchCandles.mock.calls).toEqual([
      [D0, D0 + PRICE_WINDOW_DAYS * DAY],
      [D0 + (PRICE_WINDOW_DAYS + 1) * DAY, now],
    ]);
    expect(prices!.daily).toHaveLength(PRICE_WINDOW_DAYS + 6);
    expect(prices!.daily[0]).toEqual([D0, 2]);
    expect(prices!.last).toBe(3);
  });

  it('has no prices when the market returns none', async () => {
    expect(await loadPrices(async () => [], D0, D0 + DAY)).toBeNull();
  });
});

describe('buildBurnSnapshot with prices', () => {
  it('adds the daily prices from the first burn and the latest price', async () => {
    const fetchCandles = vi.fn<CandleFetcher>(async () => [candle(D0, '6', '1', '5'), candle(D0 + DAY, '7', '1', '7.5')]);
    const snap = await buildBurnSnapshot(pages([[transfer(1, '2022-08-30T09:32:26Z', '1')]]), D0 + DAY + 60, fetchCandles);
    expect(fetchCandles).toHaveBeenCalledWith(D0, D0 + DAY + 60);
    expect(snap.prices).toEqual([
      [D0, 5],
      [D0 + DAY, 7.5],
    ]);
    expect(snap.priceNow).toBe(7);
  });

  it('still serves the burns when the prices fail, without dollar figures', async () => {
    const snap = await buildBurnSnapshot(pages([[transfer(1, '2022-08-30T09:32:26Z', '1')]]), D0 + DAY, async () => Promise.reject(new Error('whitebit 503')));
    expect(snap.burns).toHaveLength(1);
    expect(snap.prices).toBeNull();
    expect(snap.priceNow).toBeNull();
  });
});

describe('whitebitCandleFetcher', () => {
  it("asks WhiteBIT's public API for daily WBT/USDT candles in a window", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ success: true, message: null, result: [[1, '2']] })));
    expect(await whitebitCandleFetcher(fetchImpl as unknown as typeof fetch)(100, 200)).toEqual([[1, '2']]);
    const url = (fetchImpl.mock.calls as unknown as Array<[URL]>)[0]![0];
    expect(`${url.origin}${url.pathname}`).toBe('https://whitebit.com/api/v1/public/kline');
    expect(Object.fromEntries(url.searchParams)).toEqual({ market: 'WBT_USDT', interval: '1d', start: '100', end: '200', limit: '1440' });
  });

  it('fails on an error status or an unsuccessful answer', async () => {
    const busy = vi.fn(async () => new Response('busy', { status: 429 }));
    await expect(whitebitCandleFetcher(busy as unknown as typeof fetch)(1, 2)).rejects.toThrow('429');
    const refused = vi.fn(async () => new Response(JSON.stringify({ success: false, message: { end: ['End field must be less or equal then current timestamp'] }, result: null })));
    await expect(whitebitCandleFetcher(refused as unknown as typeof fetch)(1, 2)).rejects.toThrow('End field must be less');
  });
});
