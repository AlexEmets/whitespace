'use client';

import type { SoulsSnapshot } from '@/lib/soulsData';
import { useLiveResource } from './useLiveResource';

async function fetchSnapshot(): Promise<SoulsSnapshot> {
  const res = await fetch('/souls/data');
  if (!res.ok) throw new Error(`GET /souls/data -> ${res.status}`);
  return (await res.json()) as SoulsSnapshot;
}

/** The public /souls snapshot (totals, rates, leaderboard, claims), refreshed every few minutes. */
export function useSoulsSnapshot() {
  const { data, error, loading } = useLiveResource<SoulsSnapshot>({
    channel: null,
    pollMs: 5 * 60_000,
    fetcher: fetchSnapshot,
    extractFromWs: () => null,
  });
  return { snapshot: data, error, loading };
}
