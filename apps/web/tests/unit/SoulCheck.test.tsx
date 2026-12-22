import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEther } from 'viem';
import { SoulCheck } from '@/components/souls/SoulCheck';
import type { SoulInfo, SoulQuery } from '@/lib/souls';

const OWNER = '0x4aF478e0B14Abd6106766247061DEfccDb9ad859';
const OTHER = '0x00000000000000000000000000000000000000aa';

const m = vi.hoisted(() => ({
  account: { address: undefined as string | undefined, isConnected: false },
  drop: { wallets: [] as string[], missing: false, info: undefined as unknown, verified: undefined as boolean | undefined, claimedAt: undefined as bigint | undefined, percent: undefined as bigint | undefined, loading: false, error: false, refetch: () => {} },
  lookedUp: [] as Array<unknown>,
  claim: { phase: 'idle', busy: false, claim: vi.fn(), reset: vi.fn(), txHash: undefined as string | undefined, amount: undefined as bigint | undefined, error: undefined as string | undefined },
}));

vi.mock('wagmi', () => ({ useAccount: () => m.account }));
vi.mock('@/hooks/useSoulDrop', () => ({
  useSoulDrop: (query: SoulQuery | undefined) => {
    m.lookedUp.push(query);
    return query ? m.drop : { ...m.drop, info: undefined, wallets: [] };
  },
}));
vi.mock('@/hooks/useSoulClaim', () => ({ useSoulClaim: () => m.claim }));

const soul = (over: Partial<SoulInfo> = {}): SoulInfo => ({
  soulId: 1337n,
  holdWbtAmount: parseEther('200'),
  holdLevel: 2n,
  availableUnclaimedReward: parseEther('18.612654632259112715'),
  nextRewardAt: BigInt(Math.floor(Date.now() / 1000) + 21 * 86_400 + 11 * 3_600),
  nextRewardCountdown: 0n,
  ...over,
});

function lookUp(address: string) {
  fireEvent.change(screen.getByTestId('soul-address'), { target: { value: address } });
  fireEvent.click(screen.getByTestId('soul-lookup'));
}

beforeEach(() => {
  m.account = { address: undefined, isConnected: false };
  m.drop = { ...m.drop, wallets: [OWNER], missing: false, info: soul(), verified: true, claimedAt: 1_777_842_678n, percent: 1_053_588_519n, loading: false, error: false };
  m.lookedUp = [];
  m.claim = { ...m.claim, phase: 'idle', busy: false, claim: vi.fn(), reset: vi.fn(), txHash: undefined, amount: undefined, error: undefined };
});

describe('<SoulCheck>', () => {
  it('asks for a wallet before anything is looked up', () => {
    render(<SoulCheck />);
    expect(screen.getByText('Paste any wallet or Soul ID, or connect your wallet, to see its SoulDrop.')).toBeInTheDocument();
  });

  it('refuses something that is not an address, and looks up one that is, checksummed', () => {
    render(<SoulCheck />);
    lookUp('0x1234');
    expect(screen.getByText('Enter a wallet address (0x and 40 characters) or a Soul ID, like 1337.')).toBeInTheDocument();
    lookUp(OWNER.toLowerCase());
    expect(m.lookedUp.at(-1)).toEqual({ kind: 'wallet', address: OWNER });
    expect(screen.queryByText(/Enter a wallet address/)).toBeNull();
  });

  it('fills in a connected wallet and looks it up', () => {
    m.account = { address: OWNER, isConnected: true };
    render(<SoulCheck />);
    expect(screen.getByTestId('soul-address')).toHaveValue(OWNER);
    expect(m.lookedUp.at(-1)).toEqual({ kind: 'wallet', address: OWNER });
  });

  it('looks a soul up by its ID and shows the wallet behind it', () => {
    render(<SoulCheck />);
    lookUp('#1337');
    expect(m.lookedUp.at(-1)).toEqual({ kind: 'soul', soulId: 1337n });
    expect(screen.getByTestId('soul-available')).toHaveTextContent('18.6127 WBT');
    expect(screen.getByTestId('soul-wallets')).toHaveTextContent('Linked wallet0x4aF4…d859');
    expect(screen.getByRole('link', { name: /0x4aF4…d859/ })).toHaveAttribute('href', `https://explorer.whitechain.io/address/${OWNER}`);
  });

  it('lets any wallet linked to the soul claim, not only its primary one', () => {
    m.account = { address: OTHER, isConnected: true };
    m.drop = { ...m.drop, wallets: [OWNER, OTHER] };
    render(<SoulCheck />);
    lookUp('1337');
    expect(screen.getByTestId('soul-wallets')).toHaveTextContent('Linked wallets');
    expect(screen.queryByTestId('soul-not-yours')).toBeNull();
    expect(screen.queryByText(/Use my wallet/)).toBeNull();
    fireEvent.click(screen.getByTestId('soul-claim'));
    expect(m.claim.claim).toHaveBeenCalledOnce();
  });

  it('names every wallet that could claim someone else’s soul, and goes back to your own', () => {
    m.account = { address: OTHER, isConnected: true };
    m.drop = { ...m.drop, wallets: [OWNER, '0x00000000000000000000000000000000000000bb'] };
    render(<SoulCheck />);
    lookUp('1337');
    expect(screen.getByTestId('soul-not-yours')).toHaveTextContent('Connect 0x4aF4…d859 or 0x0000…00bb');
    expect(screen.queryByTestId('soul-claim')).toBeNull();
    lookUp('abc');
    expect(screen.getByText(/Enter a wallet address/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Use my wallet/));
    expect(screen.queryByText(/Enter a wallet address/)).toBeNull();
    expect(m.lookedUp.at(-1)).toEqual({ kind: 'wallet', address: OTHER });
    expect(screen.getByTestId('soul-address')).toHaveValue(OTHER);
  });

  it('does not offer your wallet while it is still finding out whose soul it is', () => {
    m.account = { address: OWNER, isConnected: true };
    m.drop = { ...m.drop, info: undefined, wallets: [], loading: true };
    render(<SoulCheck />);
    lookUp('1337');
    expect(screen.getByTestId('soul-loading')).toBeInTheDocument();
    expect(screen.queryByText(/Use my wallet/)).toBeNull();
  });

  it('reads again when the same wallet or ID is checked twice, and only then', () => {
    const refetch = vi.fn();
    m.drop = { ...m.drop, refetch };
    render(<SoulCheck />);
    lookUp('1337');
    lookUp('1338');
    lookUp(OWNER);
    lookUp('1338');
    expect(refetch).not.toHaveBeenCalled();
    lookUp('#1338');
    expect(refetch).toHaveBeenCalledTimes(1);
    lookUp(OWNER);
    lookUp(OWNER.toLowerCase());
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('says when no soul has the ID', () => {
    m.drop = { ...m.drop, info: undefined, missing: true, wallets: [] };
    render(<SoulCheck />);
    lookUp('99999');
    expect(screen.getByTestId('soul-missing')).toHaveTextContent('There is no Soul #99999');
    expect(screen.queryByTestId('soul-loading')).toBeNull();
  });

  it('shows the reward, the soul and its level for a claimable soul, and claims it from its own wallet', () => {
    m.account = { address: OWNER, isConnected: true };
    render(<SoulCheck />);
    expect(screen.getByTestId('soul-available')).toHaveTextContent('18.6127 WBT');
    expect(screen.getByTestId('soul-id')).toHaveTextContent('#1337');
    expect(screen.getByTestId('soul-level')).toHaveTextContent('2 of 12');
    expect(screen.getByTestId('soul-next')).toHaveTextContent('≈ 2.1072 WBT');
    expect(screen.getByTestId('soul-period-left')).toHaveTextContent(/^21d 1[01]h left$/);
    expect(screen.getByTestId('soul-period-day')).toHaveTextContent(/^Day 9 of 30 · next reward on \d{2} \w{3} \d{4}$/);
    expect(screen.getByRole('progressbar', { name: 'Reward period' })).toHaveAttribute('aria-valuenow', '9');
    expect(screen.queryByText(/more to level/)).toBeNull();
    fireEvent.click(screen.getByTestId('soul-claim'));
    expect(m.claim.claim).toHaveBeenCalledOnce();
    expect(screen.getByTestId('soul-claim')).toHaveTextContent('Claim 18.6127 WBT');
  });

  it('only lets the soul’s own wallet claim', () => {
    const first = render(<SoulCheck />);
    lookUp(OWNER);
    expect(screen.getByTestId('soul-connect')).toBeInTheDocument();
    expect(screen.queryByTestId('soul-claim')).toBeNull();
    first.unmount();

    m.account = { address: OTHER, isConnected: true };
    render(<SoulCheck />);
    lookUp(OWNER);
    expect(screen.getByTestId('soul-not-yours')).toHaveTextContent('Connect 0x4aF4…d859');
  });

  it('says what the wallet is doing while a claim runs, and confirms with the transaction', () => {
    m.account = { address: OWNER, isConnected: true };
    m.claim = { ...m.claim, phase: 'signing', busy: true };
    const { rerender } = render(<SoulCheck />);
    expect(screen.getByTestId('soul-claim')).toHaveTextContent('Confirm in your wallet…');
    expect(screen.getByTestId('soul-claim')).toBeDisabled();

    m.claim = { ...m.claim, phase: 'done', busy: false, txHash: `0x${'cd'.repeat(32)}`, amount: parseEther('18.6127') };
    rerender(<SoulCheck />);
    expect(screen.getByTestId('soul-claimed')).toHaveTextContent('Claimed 18.6127 WBT');
    expect(screen.getByRole('link', { name: /View transaction/ })).toHaveAttribute('href', `https://explorer.whitechain.io/tx/0x${'cd'.repeat(32)}`);
  });

  it('shows a failed claim’s reason', () => {
    m.account = { address: OWNER, isConnected: true };
    m.claim = { ...m.claim, phase: 'failed', error: 'You cancelled the transaction in your wallet.' };
    render(<SoulCheck />);
    expect(screen.getByTestId('soul-claim-error')).toHaveTextContent('You cancelled the transaction in your wallet.');
    expect(screen.getByTestId('soul-claim')).toBeEnabled();
  });

  it('explains each state that cannot claim', () => {
    m.account = { address: OWNER, isConnected: true };
    m.drop = { ...m.drop, info: soul({ soulId: 0n }) };
    const { rerender } = render(<SoulCheck />);
    expect(screen.getByTestId('soul-none')).toHaveTextContent('No WB Soul on this wallet');

    m.drop = { ...m.drop, info: soul(), verified: false };
    rerender(<SoulCheck />);
    expect(screen.getByTestId('soul-not-verified')).toHaveTextContent('not verified yet');
    expect(screen.queryByTestId('soul-claim')).toBeNull();

    m.drop = { ...m.drop, info: soul({ availableUnclaimedReward: 0n, holdWbtAmount: parseEther('5'), holdLevel: 0n }), verified: true };
    rerender(<SoulCheck />);
    expect(screen.getByTestId('soul-below-min')).toHaveTextContent('Hold at least 10 WBT');
    expect(screen.queryByTestId('soul-period')).toBeNull();

    m.drop = { ...m.drop, info: soul({ availableUnclaimedReward: 0n }), verified: true };
    rerender(<SoulCheck />);
    expect(screen.getByTestId('soul-waiting')).toHaveTextContent('Nothing to claim yet');
    expect(screen.getByTestId('soul-period')).toBeInTheDocument();
  });

  it('says when Whitechain could not be read', () => {
    m.account = { address: OWNER, isConnected: true };
    m.drop = { ...m.drop, error: true };
    render(<SoulCheck />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not read Whitechain right now');
  });

  it('names the official contract the claim goes to', () => {
    m.account = { address: OWNER, isConnected: true };
    render(<SoulCheck />);
    expect(screen.getByRole('link', { name: /0x0000…1001/ })).toHaveAttribute(
      'href',
      'https://explorer.whitechain.io/address/0x0000000000000000000000000000000000001001',
    );
  });
});
