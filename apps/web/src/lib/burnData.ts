import { WBT_ETH_TOKEN, parseBlockscoutBurns, type Burn } from './burn';
import { createSnapshotCache } from './snapshotCache';

/**
 * Every WBT burn on Ethereum, for /burn: the WBT token's transfers to the zero address, read from
 * the Ethereum Blockscout API, all pages, with the daily WBT/USDT price from WhiteBIT's public API
 * to put dollars on them. Cached for an hour (burns happen every few days). Amounts travel as raw
 * 8-decimal strings.
 */

export const BLOCKSCOUT_ETH = 'https://eth.blockscout.com';
/** Pages of 50 transfers read at most, a guard against a runaway cursor. */
export const MAX_BURN_PAGES = 60;
export const BURN_TTL_MS = 60 * 60_000;

export type BurnSnapshot = {
  updatedAt: number;
  burns: Array<{ at: number; amount: string; txHash: string }>;
  /** The address the burns come from, when they all come from one. */
  burner: string | null;
  /** `[UTC day, average WBT/USDT price that day on WhiteBIT]` from the first burn's day; null when unavailable. */
  prices: Array<[number, number]> | null;
  /** The latest WBT/USDT price on WhiteBIT. */
  priceNow: number | null;
};

export const WHITEBIT_API = 'https://whitebit.com';
/** Days of candles asked for at once; the API returns at most 1,440. */
export const PRICE_WINDOW_DAYS = 1000;
const DAY = 86_400;
const dayOf = (t: number) => t - (t % DAY);

export type CandleFetcher = (start: number, end: number) => Promise<unknown>;
export type DailyCandle = { day: number; average: number; close: number };

/**
 * WhiteBIT's daily candles `[time, open, close, high, low, WBT volume, USDT volume]` as one price
 * per UTC day: the volume-weighted average (USDT volume / WBT volume), or the close on a day
 * nothing traded. Malformed rows are skipped, never read as a zero price.
 */
export function parseCandles(rows: unknown): DailyCandle[] {
  if (!Array.isArray(rows)) return [];
  const out: DailyCandle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const [t, , closeRaw, , , baseRaw, quoteRaw] = row as unknown[];
    const close = Number(closeRaw);
    const base = Number(baseRaw);
    const quote = Number(quoteRaw);
    if (typeof t !== 'number' || t % DAY !== 0 || !(close > 0) || !Number.isFinite(base) || !Number.isFinite(quote)) continue;
    const average = base > 0 && quote > 0 ? Math.round((quote / base) * 1e4) / 1e4 : close;
    out.push({ day: t, average, close });
  }
  return out;
}

/** Daily WBT prices from `from`'s day to `now`'s, window by window; null when there are none. */
export async function loadPrices(fetchCandles: CandleFetcher, from: number, now: number): Promise<{ daily: Array<[number, number]>; last: number } | null> {
  const byDay = new Map<number, DailyCandle>();
  for (let start = dayOf(from); start <= dayOf(now); start += (PRICE_WINDOW_DAYS + 1) * DAY) {
    // The window's end is inclusive, and WhiteBIT refuses one that ends in the future.
    for (const c of parseCandles(await fetchCandles(start, Math.min(start + PRICE_WINDOW_DAYS * DAY, now)))) byDay.set(c.day, c);
  }
  const days = [...byDay.values()].sort((a, b) => a.day - b.day);
  if (days.length === 0) return null;
  return { daily: days.map((c) => [c.day, c.average]), last: days.at(-1)!.close };
}

/** Daily WBT/USDT candles from WhiteBIT's public market-data API. */
export function whitebitCandleFetcher(fetchImpl: typeof fetch = fetch): CandleFetcher {
  return async (start, end) => {
    const url = new URL(`${WHITEBIT_API}/api/v1/public/kline`);
    url.searchParams.set('market', 'WBT_USDT');
    url.searchParams.set('interval', '1d');
    url.searchParams.set('start', String(start));
    url.searchParams.set('end', String(end));
    url.searchParams.set('limit', '1440');
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`whitebit kline ${res.status}`);
    const body = (await res.json()) as { success?: boolean; message?: unknown; result?: unknown };
    if (body.success === false) throw new Error(`whitebit kline: ${JSON.stringify(body.message)}`);
    return body.result ?? [];
  };
}

export type BurnPage = { items: unknown; next: Record<string, string | number> | null };
export type BurnFetcher = (cursor: Record<string, string | number> | null) => Promise<BurnPage>;

export async function loadBurns(fetchPage: BurnFetcher): Promise<Burn[]> {
  const burns: Burn[] = [];
  let cursor: Record<string, string | number> | null = null;
  for (let page = 0; page < MAX_BURN_PAGES; page++) {
    // The explorer's first page is slow and sometimes times out: one retry per page.
    const { items, next }: BurnPage = await fetchPage(cursor).catch(() => fetchPage(cursor));
    burns.push(...parseBlockscoutBurns(items));
    if (!next) break;
    cursor = next;
  }
  return burns;
}

/**
 * The burns, newest first, and — given a candle fetcher — the WBT price for every day since the
 * first one. Prices are an extra: when they fail the burns are still served, without dollars.
 */
export async function buildBurnSnapshot(fetchPage: BurnFetcher, now: number, fetchCandles?: CandleFetcher): Promise<BurnSnapshot> {
  const burns = (await loadBurns(fetchPage)).sort((a, b) => b.at - a.at);
  const senders = new Set(burns.map((b) => b.from.toLowerCase()));
  const oldest = burns.at(-1)?.at ?? now;
  const prices = fetchCandles ? await loadPrices(fetchCandles, oldest, now).catch(() => null) : null;
  return {
    updatedAt: now,
    burns: burns.map((b) => ({ at: b.at, amount: b.amount.toString(), txHash: b.txHash })),
    burner: senders.size === 1 ? burns[0]!.from : null,
    prices: prices?.daily ?? null,
    priceNow: prices?.last ?? null,
  };
}

/** Transfers of the WBT token to the zero address, newest first, 50 a page. */
export function blockscoutBurnFetcher(fetchImpl: typeof fetch = fetch): BurnFetcher {
  return async (cursor) => {
    const url = new URL(`${BLOCKSCOUT_ETH}/api/v2/addresses/0x0000000000000000000000000000000000000000/token-transfers`);
    url.searchParams.set('type', 'ERC-20');
    url.searchParams.set('filter', 'to');
    url.searchParams.set('token', WBT_ETH_TOKEN);
    for (const [k, v] of Object.entries(cursor ?? {})) url.searchParams.set(k, String(v));
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(25_000), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`blockscout ${res.status}`);
    const body = (await res.json()) as { items?: unknown; next_page_params?: Record<string, string | number> | null };
    return { items: body.items ?? [], next: body.next_page_params ?? null };
  };
}

/** The process-wide snapshot behind GET /burn/data. */
export const getBurnSnapshot = createSnapshotCache(
  () => buildBurnSnapshot(blockscoutBurnFetcher(), Math.floor(Date.now() / 1000), whitebitCandleFetcher()),
  BURN_TTL_MS,
);
