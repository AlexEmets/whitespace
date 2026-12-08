'use client';

import { useCallback, useRef, useState } from 'react';
import { parseEventLogs, type Hex } from 'viem';
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from 'wagmi';
import { SOULDROP_ABI, SOULDROP_ADDRESS, SOULS_CHAIN_ID, SOULS_EXPLORER, claimErrorMessage } from '@/lib/souls';

/** What a wallet that has never seen Whitechain mainnet is asked to add. */
export const MAINNET_SWITCH = {
  chainId: SOULS_CHAIN_ID,
  addEthereumChainParameter: {
    chainName: 'Whitechain',
    nativeCurrency: { name: 'Whitechain', symbol: 'WBT', decimals: 18 },
    rpcUrls: ['https://rpc.whitechain.io'],
    blockExplorerUrls: [SOULS_EXPLORER],
  },
};

export type ClaimPhase = 'idle' | 'checking' | 'switching' | 'signing' | 'confirming' | 'done' | 'failed';
export type ClaimState = { phase: ClaimPhase; txHash?: Hex; amount?: bigint; error?: string };

/**
 * Claims the connected wallet's SoulDrop: `SoulDrop.claim()` on mainnet 1875, nothing else.
 *
 * The call is simulated first, so a wallet with no soul, no KYC or nothing to claim is told why
 * before any wallet prompt. Only then is the wallet moved to 1875 and asked to sign, with
 * `chainId` pinned so viem refuses to send if the switch did not take. `claim()` takes no
 * arguments: the contract pays whichever wallet calls it, so nobody can claim for anyone else.
 */
export function useSoulClaim(onClaimed?: () => void) {
  const { address, chainId } = useAccount();
  const client = usePublicClient({ chainId: SOULS_CHAIN_ID });
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const [state, setState] = useState<ClaimState>({ phase: 'idle' });
  const current = useRef(chainId);
  current.current = chainId;

  const claim = useCallback(async () => {
    if (!address || !client) return;
    try {
      setState({ phase: 'checking' });
      await client.simulateContract({ address: SOULDROP_ADDRESS, abi: SOULDROP_ABI, functionName: 'claim', account: address });
      if (current.current !== SOULS_CHAIN_ID) {
        setState({ phase: 'switching' });
        await switchChainAsync(MAINNET_SWITCH);
      }
      setState({ phase: 'signing' });
      const txHash = await writeContractAsync({
        address: SOULDROP_ADDRESS,
        abi: SOULDROP_ABI,
        functionName: 'claim',
        chainId: SOULS_CHAIN_ID,
      });
      setState({ phase: 'confirming', txHash });
      const receipt = await client.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== 'success') throw new Error('The claim transaction reverted');
      const [claimed] = parseEventLogs({ abi: SOULDROP_ABI, logs: receipt.logs, eventName: 'Claimed' });
      setState({ phase: 'done', txHash, amount: claimed?.args.amount });
      onClaimed?.();
    } catch (err) {
      setState((s) => ({ phase: 'failed', txHash: s.txHash, error: claimErrorMessage(err) }));
    }
  }, [address, client, switchChainAsync, writeContractAsync, onClaimed]);

  const reset = useCallback(() => setState({ phase: 'idle' }), []);

  return { ...state, claim, reset, busy: ['checking', 'switching', 'signing', 'confirming'].includes(state.phase) };
}
