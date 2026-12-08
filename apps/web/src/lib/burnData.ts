import { WBT_ETH_TOKEN, parseBlockscoutBurns, type Burn } from './burn';
import { createSnapshotCache } from './snapshotCache';

/**
 * Every WBT burn on Ethereum, for /burn: the WBT token's transfers to the zero address, read from
 * the Ethereum Blockscout API, all pages, cached for an hour (burns happen a few times a month).
 * Amounts travel as raw 8-decimal strings.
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
};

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

export async function buildBurnSnapshot(fetchPage: BurnFetcher, now: number): Promise<BurnSnapshot> {
  const burns = (await loadBurns(fetchPage)).sort((a, b) => b.at - a.at);
  const senders = new Set(burns.map((b) => b.from.toLowerCase()));
  return {
    updatedAt: now,
    burns: burns.map((b) => ({ at: b.at, amount: b.amount.toString(), txHash: b.txHash })),
    burner: senders.size === 1 ? burns[0]!.from : null,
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
  () => buildBurnSnapshot(blockscoutBurnFetcher(), Math.floor(Date.now() / 1000)),
  BURN_TTL_MS,
);
