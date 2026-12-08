'use client';

import type { BurnSnapshot } from '@/lib/burnData';
import { useLiveResource } from './useLiveResource';

async function fetchSnapshot(): Promise<BurnSnapshot> {
  const res = await fetch('/burn/data');
  if (!res.ok) throw new Error(`GET /burn/data -> ${res.status}`);
  return (await res.json()) as BurnSnapshot;
}

/** Every WBT burn on Ethereum, from the cached /burn/data snapshot. */
export function useBurnSnapshot() {
  const { data, error, loading } = useLiveResource<BurnSnapshot>({
    channel: null,
    pollMs: 60_000,
    fetcher: fetchSnapshot,
    extractFromWs: () => null,
  });
  return { snapshot: data, error, loading };
}
