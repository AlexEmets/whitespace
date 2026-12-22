'use client';

import { useState } from 'react';
import { useReadContract, useReadContracts } from 'wagmi';
import { zeroAddress, type Address } from 'viem';
import {
  IS_VERIFIED_ATTRIBUTE,
  SOULDROP_ABI,
  SOULDROP_ADDRESS,
  SOULDROP_LENS_ABI,
  SOULDROP_LENS_ADDRESS,
  SOULS_CHAIN_ID,
  SOUL_ATTRIBUTES_ABI,
  SOUL_ATTRIBUTES_ADDRESS,
  SOUL_REGISTRY_ABI,
  SOUL_REGISTRY_ADDRESS,
  type SoulInfo,
  type SoulQuery,
} from '@/lib/souls';

/**
 * The SoulDrop of a wallet or of a soul by its ID, read straight from Whitechain mainnet — no
 * wallet connection needed, anyone can be looked up. The lens only takes a wallet, so a Soul ID
 * is first turned into the soul's primary wallet by the registry; `missing` means no such soul
 * exists. `SoulDropLens.getSoulDropInfo` gives the soul, hold, level and claimable reward in one
 * call; KYC status, last claim, the level's current rate and every wallet linked to the soul
 * (any of them may claim) follow once a soul is found.
 */
export function useSoulDrop(query: SoulQuery | undefined) {
  // The rate is read "as of" this page view; a stable value keeps the query key stable.
  const [point] = useState(() => BigInt(Math.floor(Date.now() / 1000)));

  const bySoul = query?.kind === 'soul';
  const primaryQ = useReadContract({
    chainId: SOULS_CHAIN_ID,
    address: SOUL_REGISTRY_ADDRESS,
    abi: SOUL_REGISTRY_ABI,
    functionName: 'soulPrimaryAddress',
    args: bySoul ? [query.soulId] : undefined,
    query: { enabled: bySoul, refetchInterval: 30_000 },
  });
  const primary = bySoul ? (primaryQ.data as Address | undefined) : undefined;
  const missing = primary === zeroAddress;
  const address = query?.kind === 'wallet' ? query.address : missing ? undefined : primary;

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
      { chainId: SOULS_CHAIN_ID, address: SOUL_REGISTRY_ADDRESS, abi: SOUL_REGISTRY_ABI, functionName: 'soulAddresses', args: [soulId] },
    ],
    query: { enabled: soulId > 0n, refetchInterval: 30_000 },
  });

  const [verifiedR, claimedAtR, percentR, walletsR] = extraQ.data ?? [];
  const verified = verifiedR?.status === 'success' ? BigInt(verifiedR.result as `0x${string}`) === 1n : undefined;

  return {
    info,
    missing,
    /** Every wallet linked to the soul; just the one that was read when the list is unavailable. */
    wallets: walletsR?.status === 'success' ? (walletsR.result as readonly Address[]) : address ? [address] : [],
    verified,
    claimedAt: claimedAtR?.status === 'success' ? (claimedAtR.result as bigint) : undefined,
    percent: percentR?.status === 'success' ? (percentR.result as bigint) : undefined,
    loading: (bySoul && primaryQ.isLoading) || infoQ.isLoading || (soulId > 0n && extraQ.isLoading),
    error: (bySoul && primaryQ.isError) || infoQ.isError || extraQ.isError,
    refetch: () => {
      if (bySoul) void primaryQ.refetch();
      // refetch() runs even a disabled query, which would ask the contracts about nothing.
      if (address) void infoQ.refetch();
      if (soulId > 0n) void extraQ.refetch();
    },
  };
}
