import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, parseEther } from 'viem';
import { MAINNET_SWITCH, useSoulClaim } from '@/hooks/useSoulClaim';
import { SOULDROP_ABI, SOULDROP_ADDRESS } from '@/lib/souls';

const OWNER = '0x4aF478e0B14Abd6106766247061DEfccDb9ad859';
const TX = `0x${'cd'.repeat(32)}` as const;

const w = vi.hoisted(() => ({
  chainId: 1874 as number,
  address: undefined as string | undefined,
  simulate: vi.fn(),
  receipt: vi.fn(),
  switchChain: vi.fn(),
  write: vi.fn(),
}));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: w.address, chainId: w.chainId }),
  usePublicClient: () => ({ simulateContract: w.simulate, waitForTransactionReceipt: w.receipt }),
  useSwitchChain: () => ({ switchChainAsync: w.switchChain }),
  useWriteContract: () => ({ writeContractAsync: w.write }),
}));

const claimedLog = (amount: bigint) => ({
  address: SOULDROP_ADDRESS,
  topics: encodeEventTopics({ abi: SOULDROP_ABI, eventName: 'Claimed', args: { soulId: 1337n } }),
  data: encodeAbiParameters([{ type: 'uint256' }], [amount]),
  blockNumber: 1n,
  transactionHash: TX,
  logIndex: 0,
  blockHash: `0x${'00'.repeat(32)}`,
  transactionIndex: 0,
  removed: false,
});

beforeEach(() => {
  w.chainId = 1874;
  w.address = OWNER;
  w.simulate.mockReset().mockResolvedValue({});
  w.switchChain.mockReset().mockResolvedValue(undefined);
  w.write.mockReset().mockResolvedValue(TX);
  w.receipt.mockReset().mockResolvedValue({ status: 'success', logs: [claimedLog(parseEther('18.6126'))] });
});

describe('useSoulClaim', () => {
  it('simulates, moves the wallet to mainnet, sends claim() to SoulDrop and reports what was paid', async () => {
    const onClaimed = vi.fn();
    const { result } = renderHook(() => useSoulClaim(onClaimed));
    await act(() => result.current.claim());

    expect(w.simulate).toHaveBeenCalledWith(expect.objectContaining({ address: SOULDROP_ADDRESS, functionName: 'claim', account: OWNER }));
    expect(w.switchChain).toHaveBeenCalledWith(MAINNET_SWITCH);
    expect(MAINNET_SWITCH.chainId).toBe(1875);
    expect(w.write).toHaveBeenCalledWith({ address: SOULDROP_ADDRESS, abi: SOULDROP_ABI, functionName: 'claim', chainId: 1875 });
    expect(w.write.mock.calls[0]![0]).not.toHaveProperty('args');
    expect(w.simulate.mock.invocationCallOrder[0]!).toBeLessThan(w.switchChain.mock.invocationCallOrder[0]!);
    expect(result.current).toMatchObject({ phase: 'done', txHash: TX, amount: parseEther('18.6126'), busy: false });
    expect(onClaimed).toHaveBeenCalledOnce();
  });

  it('does not ask to switch a wallet that is already on mainnet', async () => {
    w.chainId = 1875;
    const { result } = renderHook(() => useSoulClaim());
    await act(() => result.current.claim());
    expect(w.switchChain).not.toHaveBeenCalled();
    expect(w.write).toHaveBeenCalledOnce();
  });

  it('says why before any wallet prompt when the contract would refuse', async () => {
    w.simulate.mockRejectedValue({ shortMessage: 'reverted with the following reason:\nSoulDrop: soul is not verified' });
    const { result } = renderHook(() => useSoulClaim());
    await act(() => result.current.claim());
    expect(w.switchChain).not.toHaveBeenCalled();
    expect(w.write).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ phase: 'failed', error: expect.stringMatching(/not verified/) });
  });

  it('tells the holder they cancelled when the wallet rejects', async () => {
    w.write.mockRejectedValue({ name: 'UserRejectedRequestError', message: 'User rejected the request.' });
    const { result } = renderHook(() => useSoulClaim());
    await act(() => result.current.claim());
    expect(result.current).toMatchObject({ phase: 'failed', error: 'You cancelled the transaction in your wallet.' });
  });

  it('fails a transaction that reverted on chain, keeping its hash', async () => {
    const onClaimed = vi.fn();
    w.receipt.mockResolvedValue({ status: 'reverted', logs: [] });
    const { result } = renderHook(() => useSoulClaim(onClaimed));
    await act(() => result.current.claim());
    expect(result.current).toMatchObject({ phase: 'failed', txHash: TX });
    expect(onClaimed).not.toHaveBeenCalled();
  });

  it('does nothing without a connected wallet', async () => {
    w.address = undefined;
    const { result } = renderHook(() => useSoulClaim());
    await act(() => result.current.claim());
    expect(w.simulate).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
  });
});
