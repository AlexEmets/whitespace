import type { Hex } from 'viem';
import { formatMoney } from './money';

/**
 * WhiteBIT's WBT burns, as Ethereum records them. Every burn is a transfer of the WBT ERC-20 to
 * the zero address — WhiteBIT's own burn page links each one to Etherscan — so the history here
 * is read from the chain (via the Ethereum Blockscout API), not copied from anyone's table.
 *
 * Amounts are raw token units: the Ethereum WBT token has 8 decimals.
 */

export const WBT_ETH_TOKEN = '0x925206b8a707096Ed26ae47C84747fE0bb734F59';
export const WBT_ETH_DECIMALS = 8;
const UNIT = 10n ** BigInt(WBT_ETH_DECIMALS);

export const ETHERSCAN = 'https://etherscan.io';
export const etherscanTx = (hash: string) => `${ETHERSCAN}/tx/${hash}`;
export const etherscanAddress = (address: string) => `${ETHERSCAN}/address/${address}`;

const ZERO = '0x0000000000000000000000000000000000000000';
const DAY = 86_400;
const WEEK = 7 * DAY;

export type Burn = { at: number; amount: bigint; txHash: Hex; from: string };

type BlockscoutTransfer = {
  timestamp?: unknown;
  transaction_hash?: unknown;
  from?: { hash?: unknown } | null;
  to?: { hash?: unknown } | null;
  total?: { value?: unknown; decimals?: unknown } | null;
};

/**
 * Burns out of Blockscout's token-transfer items: transfers to the zero address only, with a
 * well-formed time, amount and hash. Anything else is skipped rather than counted as zero.
 */
export function parseBlockscoutBurns(items: unknown): Burn[] {
  if (!Array.isArray(items)) return [];
  const out: Burn[] = [];
  for (const raw of items as BlockscoutTransfer[]) {
    if (typeof raw?.to?.hash !== 'string' || raw.to.hash.toLowerCase() !== ZERO) continue;
    const at = typeof raw.timestamp === 'string' ? Date.parse(raw.timestamp) : NaN;
    const value = raw.total?.value;
    if (!Number.isFinite(at) || typeof value !== 'string' || !/^\d+$/.test(value)) continue;
    if (String(raw.total?.decimals ?? WBT_ETH_DECIMALS) !== String(WBT_ETH_DECIMALS)) continue;
    if (typeof raw.transaction_hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(raw.transaction_hash)) continue;
    out.push({
      at: Math.floor(at / 1000),
      amount: BigInt(value),
      txHash: raw.transaction_hash as Hex,
      from: typeof raw.from?.hash === 'string' ? raw.from.hash : '',
    });
  }
  return out;
}

/** WBT for display: whole coins from 1,000, two decimals below. */
export function formatBurnWbt(amount: bigint): string {
  const digits = amount >= 1_000n * UNIT || amount % UNIT === 0n ? 0 : 2;
  return formatMoney(amount, WBT_ETH_DECIMALS, { fractionDigits: digits });
}

/** A compact figure for tiles and axes: 134.9M, 33.4K, 512. */
export function compactWbt(amount: bigint): string {
  const n = Number(amount / UNIT);
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 1 : 2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(n);
}

export function burnTotals(burns: Burn[], now: number) {
  const year = new Date(now * 1000).getUTCFullYear();
  let total = 0n;
  let thisYear = 0n;
  for (const b of burns) {
    total += b.amount;
    if (new Date(b.at * 1000).getUTCFullYear() === year) thisYear += b.amount;
  }
  const byTime = [...burns].sort((a, b) => a.at - b.at);
  return { total, thisYear, count: burns.length, first: byTime[0] ?? null, last: byTime.at(-1) ?? null };
}

export type BurnBucket = { start: number; end: number; total: bigint; count: number };

/** Burns in `count` seven-day windows ending at `now`, oldest first. */
export function weeklyBurns(burns: Burn[], now: number, count: number): BurnBucket[] {
  const first = now - count * WEEK;
  const out: BurnBucket[] = Array.from({ length: count }, (_, i) => ({ start: first + i * WEEK, end: first + (i + 1) * WEEK, total: 0n, count: 0 }));
  for (const b of burns) {
    if (b.at < first || b.at > now) continue;
    const bucket = out[Math.min(count - 1, Math.floor((b.at - first) / WEEK))]!;
    bucket.total += b.amount;
    bucket.count += 1;
  }
  return out;
}

/** Burns per calendar month (UTC) from the first burn's month to `now`'s, oldest first. */
export function monthlyBurns(burns: Burn[], now: number): BurnBucket[] {
  if (burns.length === 0) return [];
  const firstAt = Math.min(...burns.map((b) => b.at));
  const d = new Date(firstAt * 1000);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  const endNow = new Date(now * 1000);
  const out: BurnBucket[] = [];
  while (y < endNow.getUTCFullYear() || (y === endNow.getUTCFullYear() && m <= endNow.getUTCMonth())) {
    const start = Date.UTC(y, m, 1) / 1000;
    const end = Date.UTC(y, m + 1, 1) / 1000;
    out.push({ start, end, total: 0n, count: 0 });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  for (const b of burns) {
    const i = out.findIndex((x) => b.at >= x.start && b.at < x.end);
    if (i >= 0) {
      out[i]!.total += b.amount;
      out[i]!.count += 1;
    }
  }
  return out;
}

/** The running total after each burn, oldest first: the cumulative line. */
export function cumulativeBurns(burns: Burn[]): Array<{ at: number; total: bigint }> {
  let total = 0n;
  return [...burns]
    .sort((a, b) => a.at - b.at)
    .map((b) => {
      total += b.amount;
      return { at: b.at, total };
    });
}

export const PACE_WEEKS = 12;
const PACE_WINDOW = 4;

/**
 * The current pace, per week: the average of the last {PACE_WEEKS} weeks, and as a range the
 * slowest and fastest four-week stretch inside them. Null before there are 12 weeks of burns.
 */
export function burnPace(burns: Burn[], now: number): { perWeek: bigint; low: bigint; high: bigint } | null {
  const first = burns.length ? Math.min(...burns.map((b) => b.at)) : now;
  if (now - first < PACE_WEEKS * WEEK) return null;
  const weeks = weeklyBurns(burns, now, PACE_WEEKS).map((w) => w.total);
  const perWeek = weeks.reduce((a, b) => a + b, 0n) / BigInt(PACE_WEEKS);
  let low: bigint | null = null;
  let high = 0n;
  for (let i = 0; i + PACE_WINDOW <= weeks.length; i++) {
    const avg = weeks.slice(i, i + PACE_WINDOW).reduce((a, b) => a + b, 0n) / BigInt(PACE_WINDOW);
    if (low === null || avg < low) low = avg;
    if (avg > high) high = avg;
  }
  return { perWeek, low: low ?? perWeek, high };
}

/**
 * Where the pace leads by `target`: what would be burned from `now` until then at the average,
 * slowest and fastest pace, and the running total at the average. Whole weeks, never negative.
 */
export function forecastBurns(total: bigint, pace: { perWeek: bigint; low: bigint; high: bigint }, now: number, target: number) {
  const weeks = BigInt(Math.max(0, Math.floor((target - now) / WEEK)));
  return {
    weeks: Number(weeks),
    more: pace.perWeek * weeks,
    moreLow: pace.low * weeks,
    moreHigh: pace.high * weeks,
    totalThen: total + pace.perWeek * weeks,
  };
}
