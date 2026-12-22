import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { zeroAddress } from 'viem';
import { useSoulDrop } from '@/hooks/useSoulDrop';
import { SOUL_REGISTRY_ADDRESS } from '@/lib/souls';

const PRIMARY = '0x4aF478e0B14Abd6106766247061DEfccDb9ad859';
const SECOND = '0x00000000000000000000000000000000000000AA';

type Read = { functionName: string; args?: readonly unknown[]; query: { enabled: boolean; refetchInterval?: number } };
type Result = { data?: unknown; isLoading: boolean; isError: boolean; refetch: () => void };

const m = vi.hoisted(() => ({ reads: {} as Record<string, unknown>, extra: {} as unknown, calls: [] as unknown[], contracts: [] as unknown[] }));
const idle = (): Result => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });

vi.mock('wagmi', () => ({
  useReadContract: (read: Read) => {
    m.calls.push(read);
    return read.query.enabled ? m.reads[read.functionName] : { ...idle(), refetch: (m.reads[read.functionName] as Result).refetch };
  },
  useReadContracts: (read: { contracts: unknown[]; query: { enabled: boolean } }) => {
    m.contracts = read.contracts;
    return read.query.enabled ? m.extra : { ...idle(), refetch: (m.extra as Result).refetch };
  },
}));

const ok = (data: unknown): Result => ({ ...idle(), data });
const lensCall = () => (m.calls as Read[]).filter((c) => c.functionName === 'getSoulDropInfo').at(-1)!;
const INFO = { soulId: 1337n, holdLevel: 2n };

beforeEach(() => {
  m.calls = [];
  m.reads = { soulPrimaryAddress: ok(PRIMARY), getSoulDropInfo: ok(INFO) };
  m.extra = ok([
    { status: 'success', result: `0x${'0'.repeat(39)}1` },
    { status: 'success', result: 5n },
    { status: 'success', result: 7n },
    { status: 'success', result: [PRIMARY, SECOND] },
  ]);
});

describe('useSoulDrop', () => {
  it('reads nothing without a query', () => {
    const { result } = renderHook(() => useSoulDrop(undefined));
    expect((m.calls as Read[]).every((c) => !c.query.enabled)).toBe(true);
    expect(result.current).toMatchObject({ missing: false, loading: false, error: false, wallets: [] });
  });

  it('reads a wallet directly, without asking the registry for it', () => {
    const { result } = renderHook(() => useSoulDrop({ kind: 'wallet', address: SECOND }));
    expect((m.calls as Read[]).find((c) => c.functionName === 'soulPrimaryAddress')!.query.enabled).toBe(false);
    expect(lensCall().args).toEqual([SECOND]);
    expect(result.current).toMatchObject({ info: INFO, verified: true, wallets: [PRIMARY, SECOND] });
  });

  it('turns a Soul ID into its primary wallet and reads that', () => {
    const { result } = renderHook(() => useSoulDrop({ kind: 'soul', soulId: 1337n }));
    expect((m.calls as Read[])[0]).toMatchObject({ functionName: 'soulPrimaryAddress', args: [1337n] });
    expect(lensCall().args).toEqual([PRIMARY]);
    expect(m.contracts[3]).toMatchObject({ address: SOUL_REGISTRY_ADDRESS, functionName: 'soulAddresses', args: [1337n] });
    expect(result.current).toMatchObject({ info: INFO, missing: false, claimedAt: 5n, percent: 7n, wallets: [PRIMARY, SECOND] });
  });

  it('reports a Soul ID nobody has, and does not read the zero address', () => {
    m.reads.soulPrimaryAddress = ok(zeroAddress);
    const { result } = renderHook(() => useSoulDrop({ kind: 'soul', soulId: 99_999n }));
    expect(lensCall().query.enabled).toBe(false);
    expect(result.current).toMatchObject({ missing: true, loading: false, error: false, info: undefined, wallets: [] });
  });

  it('is loading while the ID is resolved, and an error when it cannot be', () => {
    m.reads.soulPrimaryAddress = { ...idle(), isLoading: true };
    expect(renderHook(() => useSoulDrop({ kind: 'soul', soulId: 1337n })).result.current.loading).toBe(true);
    m.reads.soulPrimaryAddress = { ...idle(), isError: true };
    expect(renderHook(() => useSoulDrop({ kind: 'soul', soulId: 1337n })).result.current).toMatchObject({ error: true, missing: false });
  });

  it('falls back to the wallet it read when the linked list fails', () => {
    m.extra = ok([{ status: 'success', result: '0x01' }, { status: 'success', result: 5n }, { status: 'success', result: 7n }, { status: 'failure' }]);
    const { result } = renderHook(() => useSoulDrop({ kind: 'soul', soulId: 1337n }));
    expect(result.current.wallets).toEqual([PRIMARY]);
  });

  it('keeps retrying the ID on its own, like the other reads', () => {
    renderHook(() => useSoulDrop({ kind: 'soul', soulId: 1337n }));
    expect((m.calls as Read[])[0]!.query.refetchInterval).toBe(30_000);
  });

  it('retries only the ID when there is no wallet to read yet', () => {
    m.reads.soulPrimaryAddress = { ...idle(), isError: true };
    renderHook(() => useSoulDrop({ kind: 'soul', soulId: 1337n })).result.current.refetch();
    expect((m.reads.soulPrimaryAddress as Result).refetch).toHaveBeenCalledOnce();
    expect((m.reads.getSoulDropInfo as Result).refetch).not.toHaveBeenCalled();
    expect((m.extra as Result).refetch).not.toHaveBeenCalled();
  });

  it('refetches the wallet behind an ID only for an ID lookup', () => {
    const primary = m.reads.soulPrimaryAddress as Result;
    renderHook(() => useSoulDrop({ kind: 'wallet', address: PRIMARY })).result.current.refetch();
    expect(primary.refetch).not.toHaveBeenCalled();
    renderHook(() => useSoulDrop({ kind: 'soul', soulId: 1337n })).result.current.refetch();
    expect(primary.refetch).toHaveBeenCalledOnce();
    expect((m.reads.getSoulDropInfo as Result).refetch).toHaveBeenCalledTimes(2);
    expect((m.extra as Result).refetch).toHaveBeenCalledTimes(2);
  });
});
