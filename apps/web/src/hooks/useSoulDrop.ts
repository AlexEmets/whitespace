'use client';

import { useState } from 'react';
import { useReadContract, useReadContracts } from 'wagmi';
import type { Address } from 'viem';
import {
  IS_VERIFIED_ATTRIBUTE,
  SOULDROP_ABI,
  SOULDROP_ADDRESS,
  SOULDROP_LENS_ABI,
  SOULDROP_LENS_ADDRESS,
  SOULS_CHAIN_ID,
  SOUL_ATTRIBUTES_ABI,
  SOUL_ATTRIBUTES_ADDRESS,
  type SoulInfo,
} from '@/lib/souls';

/**
 * One wallet's SoulDrop, read straight from Whitechain mainnet — no wallet connection needed,
 * any address can be looked up. `SoulDropLens.getSoulDropInfo` gives the soul, hold, level and
 * claimable reward in one call; KYC status, last claim and the level's current rate follow
 * once a soul is found.
 */
export function useSoulDrop(address: Address | undefined) {
  // The rate is read "as of" this page view; a stable value keeps the query key stable.
  const [point] = useState(() => BigInt(Math.floor(Date.now() / 1000)));

  const infoQ = useReadContract({
    chainId: SOULS_CHAIN_ID,
    address: SOULDROP_LENS_ADDRESS,
    abi: SOULDROP_LENS_ABI,
    functionName: 'getSoulDropInfo',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address), refetchInterval: 30_000 },
  });

  const info = infoQ.data as SoulInfo | undefined;
  const soulId = info?.soulId ?? 0n;
  const level = Number(info?.holdLevel ?? 0n);

  const extraQ = useReadContracts({
    contracts: [
      { chainId: SOULS_CHAIN_ID, address: SOUL_ATTRIBUTES_ADDRESS, abi: SOUL_ATTRIBUTES_ABI, functionName: 'soulAttributeValue', args: [soulId, IS_VERIFIED_ATTRIBUTE] },
      { chainId: SOULS_CHAIN_ID, address: SOULDROP_ADDRESS, abi: SOULDROP_ABI, functionName: 'claimedAtBySoul', args: [soulId] },
      { chainId: SOULS_CHAIN_ID, address: SOULDROP_ADDRESS, abi: SOULDROP_ABI, functionName: 'percentByHoldLevelAt', args: [level, point] },
    ],
    query: { enabled: soulId > 0n, refetchInterval: 30_000 },
  });

  const [verifiedR, claimedAtR, percentR] = extraQ.data ?? [];
  const verified = verifiedR?.status === 'success' ? BigInt(verifiedR.result as `0x${string}`) === 1n : undefined;

  return {
    info,
    verified,
    claimedAt: claimedAtR?.status === 'success' ? (claimedAtR.result as bigint) : undefined,
    percent: percentR?.status === 'success' ? (percentR.result as bigint) : undefined,
    loading: infoQ.isLoading || (soulId > 0n && extraQ.isLoading),
    error: infoQ.isError || extraQ.isError,
    refetch: () => {
      void infoQ.refetch();
      void extraQ.refetch();
    },
  };
}
