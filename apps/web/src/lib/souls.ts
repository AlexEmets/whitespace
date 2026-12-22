import { getAddress, isAddress, parseAbi, type Address, type Hex } from 'viem';
import { formatMoney } from './money';

/**
 * WhiteBIT's SoulDrop on Whitechain **mainnet 1875**: a monthly WBT reward for every verified
 * WB Soul that holds at least 10 WBT. Today the only official way to claim it is a contract
 * call from the block explorer; /souls lets a holder check any wallet or Soul ID and claim from here.
 *
 * Everything below was read from the verified contracts on explorer.whitechain.io, not from
 * docs: the SoulDrop and registries are system predeploys at fixed addresses, and the reward
 * rules (levels, rates, who may claim) are their code. The page never touches anything but
 * these addresses, and the one transaction it ever sends is `SoulDrop.claim()`.
 */

export const SOULS_CHAIN_ID = 1875 as const;

/** The SoulDrop contract: holds the reward pool and pays `claim()`. */
export const SOULDROP_ADDRESS: Address = '0x0000000000000000000000000000000000001001';
/** Read helper that bundles a wallet's soul, hold, level and rewards into one call. */
export const SOULDROP_LENS_ADDRESS: Address = '0x513B1CF705F2E3F75b01f9D05C3267387eB36739';
export const SOUL_REGISTRY_ADDRESS: Address = '0x0000000000000000000000000000000000002000';
export const SOUL_ATTRIBUTES_ADDRESS: Address = '0x0000000000000000000000000000000000002002';
/** The attribute whose value is a soul's hold amount in wei (as a bytes20/uint160). */
export const HOLD_AMOUNT_ATTRIBUTE: Address = '0xE6246B2C5bC67976eD6e28583e94a2a63ff36c93';
/** The attribute that is 1 when the soul's owner passed WhiteBIT KYC. */
export const IS_VERIFIED_ATTRIBUTE: Address = '0xd88fa142B67F561C5f2Cbf803bF5AE906a8f1e41';

export const SOULS_EXPLORER = (process.env.NEXT_PUBLIC_MAINNET_EXPLORER ?? 'https://explorer.whitechain.io').replace(/\/+$/, '');

/** One reward period, `SoulDropLens.PERIOD()`: 30 days. */
export const PERIOD_SECONDS = 2_592_000;

/** Weeks of claims the /souls chart covers. */
export const CHART_WEEKS = 12;

const WBT = 10n ** 18n;

/**
 * Lowest hold, in WBT, for each level: index = level. A transcription of
 * `HoldAmount.levelFromAmount` — level 0 (under 10 WBT) earns nothing.
 */
const LEVEL_FLOORS_WBT = [0n, 10n, 200n, 1_500n, 4_000n, 10_000n, 16_000n, 30_000n, 60_000n, 100_000n, 160_000n, 2_000_000n, 6_000_000n];
export const LEVEL_FLOORS = LEVEL_FLOORS_WBT.map((w) => w * WBT);
export const MAX_LEVEL = LEVEL_FLOORS.length - 1;
/** The smallest hold that earns a reward: 10 WBT. */
export const MIN_HOLD = LEVEL_FLOORS[1]!;

export const SOULDROP_ABI = parseAbi([
  'function claim()',
  'function getSoulReward(uint256 soulId) view returns (uint256)',
  'function claimedAtBySoul(uint256 soulId) view returns (uint256)',
  'function percentByHoldLevelAt(uint8 level, uint256 point) view returns (uint256)',
  'function paused() view returns (bool)',
  'event Claimed(uint256 indexed soulId, uint256 amount)',
]);

export const SOULDROP_LENS_ABI = parseAbi([
  'struct SoulDropInfo { uint256 soulId; uint256 holdWbtAmount; uint256 holdLevel; uint256 nextReward; uint256 nextRewardCountdown; uint256 nextRewardAt; uint256 availableUnclaimedReward; }',
  'function getSoulDropInfo(address user) view returns (SoulDropInfo info)',
]);

export const SOUL_REGISTRY_ABI = parseAbi([
  'function lastSoulId() view returns (uint256)',
  'function soulOf(address user) view returns (uint256)',
  'function soulPrimaryAddress(uint256 soulId) view returns (address)',
  'function soulAddresses(uint256 soulId) view returns (address[])',
]);

export const SOUL_ATTRIBUTES_ABI = parseAbi([
  'function soulAttributeValue(uint256 soulId, address attribute) view returns (bytes20)',
  'function soulsCountByAttribute(address attribute) view returns (uint256)',
  'function soulAndValueByAttributeAtIndex(address attribute, uint256 index) view returns (uint256, bytes20)',
]);

/** `HoldAmount.levelFromAmount`, in TypeScript: the highest level whose floor `amount` reaches. */
export function levelFromAmount(amount: bigint): number {
  let level = 0;
  for (let i = 1; i < LEVEL_FLOORS.length; i++) if (amount >= LEVEL_FLOORS[i]!) level = i;
  return level;
}

/** The hold range of a level, in wei: `max` is exclusive, null for the top level. */
export function levelRange(level: number): { min: bigint; max: bigint | null } {
  return { min: LEVEL_FLOORS[level]!, max: level < MAX_LEVEL ? LEVEL_FLOORS[level + 1]! : null };
}

/** A hold-amount attribute value (bytes20 holding a uint160 of wei) as an amount. */
export function decodeHoldValue(value: Hex): bigint {
  return BigInt(value);
}

/**
 * `percentByHoldLevelAt` is a percent with 9 decimals: 1053588519 is 1.053588519% a period.
 * Shown to three decimals, rounded in bigint.
 */
export function formatPeriodRate(percentRaw: bigint): string {
  return `${formatMoney(percentRaw, 9, { fractionDigits: 3 })}%`;
}

/** The same rate over a year, without compounding (365 days / 30-day periods), one decimal. */
export function formatYearlyRate(percentRaw: bigint): string {
  return `${formatMoney((percentRaw * 365n) / 30n, 9, { fractionDigits: 1 })}%`;
}

/** What one 30-day period pays on `hold` wei at `percentRaw`: hold × percent / 100. */
export function periodReward(hold: bigint, percentRaw: bigint): bigint {
  return (hold * percentRaw) / (100n * 10n ** 9n);
}

/** What a visitor can look up: a wallet, or a soul by its number. */
export type SoulQuery = { kind: 'wallet'; address: Address } | { kind: 'soul'; soulId: bigint };

/**
 * The lookup field's text as a query: a wallet address, or a Soul ID written "1337", "#1337" or
 * "Soul #1337". Null for anything else. Soul IDs start at 1; the 18-digit cap is far above any
 * real one and keeps a mangled address from being read as a number.
 */
export function parseSoulQuery(text: string): SoulQuery | null {
  const value = text.trim();
  if (isAddress(value)) return { kind: 'wallet', address: getAddress(value) };
  const id = /^(?:soul\s*)?#?\s*(\d{1,18})$/i.exec(value)?.[1];
  if (id === undefined || BigInt(id) === 0n) return null;
  return { kind: 'soul', soulId: BigInt(id) };
}

export type SoulInfo = {
  soulId: bigint;
  holdWbtAmount: bigint;
  holdLevel: bigint;
  availableUnclaimedReward: bigint;
  nextRewardAt: bigint;
  nextRewardCountdown: bigint;
};

export type SoulStatus = 'no-soul' | 'not-verified' | 'claimable' | 'below-min' | 'waiting';

/**
 * Where a wallet stands, in the order `claim()` checks: a soul first, then KYC, then a reward.
 * A reward can be waiting even under 10 WBT (withholdings from before a hold drop), so
 * "claimable" is decided before the minimum.
 */
export function soulStatus(info: SoulInfo, verified: boolean): SoulStatus {
  if (info.soulId === 0n) return 'no-soul';
  if (!verified) return 'not-verified';
  if (info.availableUnclaimedReward > 0n) return 'claimable';
  if (info.holdWbtAmount < MIN_HOLD) return 'below-min';
  return 'waiting';
}

const REVERTS: Array<[RegExp, string]> = [
  [/not present in souls registry/i, 'This wallet is not linked to a WB Soul.'],
  [/soul is not verified/i, 'This WB Soul is not verified yet. Finish verification on WhiteBIT first.'],
  [/nothing to claim/i, 'There is nothing to claim yet.'],
  [/paused/i, 'SoulDrop is paused right now. Try again later.'],
  [/insufficient funds/i, 'This wallet needs a little WBT on Whitechain to pay the fee.'],
];

/** A claim failure as one sentence a holder can act on; never a raw RPC dump. */
export function claimErrorMessage(err: unknown): string {
  const e = err as { name?: string; code?: number; shortMessage?: string; message?: string; cause?: unknown } | null;
  const chain: Array<typeof e> = [];
  for (let cur = e, i = 0; cur && i < 6; cur = cur.cause as typeof e, i++) chain.push(cur);
  if (chain.some((c) => c?.name === 'UserRejectedRequestError' || c?.code === 4001)) {
    return 'You cancelled the transaction in your wallet.';
  }
  const text = chain.map((c) => `${c?.shortMessage ?? ''} ${c?.message ?? ''}`).join(' ');
  for (const [pattern, message] of REVERTS) if (pattern.test(text)) return message;
  return 'The claim did not go through. Nothing was sent; try again in a moment.';
}

export type SoulClaim = { soulId: bigint; amount: bigint; at: number; txHash: Hex };

type ExplorerLog = {
  transaction_hash?: unknown;
  block_timestamp?: unknown;
  decoded?: { method_call?: unknown; parameters?: Array<{ name?: unknown; value?: unknown }> } | null;
};

/**
 * `Claimed` events from the explorer's address-logs API (newest first). Anything that is not a
 * well-formed Claimed log is skipped rather than shown as a zero.
 */
export function parseExplorerClaims(items: unknown): SoulClaim[] {
  if (!Array.isArray(items)) return [];
  const out: SoulClaim[] = [];
  for (const raw of items as ExplorerLog[]) {
    const call = raw?.decoded?.method_call;
    if (typeof call !== 'string' || !call.startsWith('Claimed(')) continue;
    const param = (name: string) => raw.decoded?.parameters?.find((p) => p.name === name)?.value;
    const soulId = param('soulId');
    const amount = param('amount');
    const at = typeof raw.block_timestamp === 'string' ? Date.parse(raw.block_timestamp) : NaN;
    if (typeof soulId !== 'string' || typeof amount !== 'string' || !Number.isFinite(at)) continue;
    if (typeof raw.transaction_hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(raw.transaction_hash)) continue;
    if (!/^\d+$/.test(soulId) || !/^\d+$/.test(amount)) continue;
    out.push({ soulId: BigInt(soulId), amount: BigInt(amount), at: Math.floor(at / 1000), txHash: raw.transaction_hash as Hex });
  }
  return out;
}

export type WeekTotal = { start: number; total: bigint; count: number };

/**
 * Claims summed into `weeks` seven-day buckets ending at `now`, oldest first. A claim exactly on
 * a boundary belongs to the later week; claims outside the window are left out.
 */
export function weeklyClaimTotals(claims: SoulClaim[], now: number, weeks: number): WeekTotal[] {
  const WEEK = 7 * 86_400;
  const first = now - weeks * WEEK;
  const buckets: WeekTotal[] = Array.from({ length: weeks }, (_, i) => ({ start: first + i * WEEK, total: 0n, count: 0 }));
  for (const c of claims) {
    if (c.at < first || c.at > now) continue;
    const i = Math.min(weeks - 1, Math.floor((c.at - first) / WEEK));
    buckets[i]!.total += c.amount;
    buckets[i]!.count += 1;
  }
  return buckets;
}

export type HoldEntry = { soulId: bigint; hold: bigint };

/** Every soul with a hold, summed: how many earn (10 WBT and up), and the WBT they hold. */
export function summarizeHolders(entries: HoldEntry[]): { earning: number; totalHold: bigint; ranked: HoldEntry[] } {
  let earning = 0;
  let totalHold = 0n;
  for (const e of entries) {
    totalHold += e.hold;
    if (e.hold >= MIN_HOLD) earning += 1;
  }
  const ranked = [...entries].sort((a, b) => (b.hold === a.hold ? (a.soulId < b.soulId ? -1 : 1) : b.hold > a.hold ? 1 : -1));
  return { earning, totalHold, ranked };
}

export function explorerTxUrl(hash: string): string {
  return `${SOULS_EXPLORER}/tx/${hash}`;
}

export function explorerAddressUrl(address: string): string {
  return `${SOULS_EXPLORER}/address/${address}`;
}

/** WBT for display: whole coins from 1,000 up, two decimals from 1, four below. */
export function formatWbt(wei: bigint, fractionDigits?: number): string {
  if (wei === 0n) return '0';
  const abs = wei < 0n ? -wei : wei;
  const digits = fractionDigits ?? (abs >= 1_000n * WBT || abs % WBT === 0n ? 0 : abs >= WBT ? 2 : 4);
  return formatMoney(wei, 18, { fractionDigits: digits });
}

/** Time left as the two largest units: "21d 10h", "4h 05m", "3m 07s"; "now" at zero. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s === 0) return 'now';
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  return `${m}m ${pad(s % 60)}s`;
}

/** How long ago `at` was, in the largest whole unit. */
export function formatAgo(now: number, at: number): string {
  const s = Math.max(0, now - at);
  if (s < 60) return 'just now';
  if (s < 3_600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3_600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
}

/**
 * Where a soul is in its current 30-day reward period, from the lens's `nextRewardAt` (the end
 * of the running period): the share elapsed, the day of the period (1–30) and the seconds left.
 */
export function periodProgress(nextRewardAt: number, now: number): { elapsed: number; day: number; left: number } {
  const start = nextRewardAt - PERIOD_SECONDS;
  const done = Math.min(PERIOD_SECONDS, Math.max(0, now - start));
  return {
    elapsed: done / PERIOD_SECONDS,
    day: Math.min(30, Math.floor(done / 86_400) + 1),
    left: Math.max(0, nextRewardAt - now),
  };
}
