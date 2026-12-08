import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChainGuard } from '@/components/ChainGuard';

const m = vi.hoisted(() => ({ pathname: '/trade', wrong: true }));
vi.mock('next/navigation', () => ({ usePathname: () => m.pathname }));
vi.mock('@/hooks/useChainGuard', () => ({
  useChainGuard: () => ({ isConnected: true, isWrongChain: m.wrong, isSwitching: false, requestSwitch: vi.fn(), switchError: null }),
}));

beforeEach(() => {
  m.pathname = '/trade';
  m.wrong = true;
});

describe('<ChainGuard>', () => {
  it('warns a wallet off testnet on the trading pages', () => {
    render(<ChainGuard />);
    expect(screen.getByTestId('chain-guard-banner')).toBeInTheDocument();
  });

  it('stays quiet on /souls, which runs on Whitechain mainnet', () => {
    m.pathname = '/souls';
    render(<ChainGuard />);
    expect(screen.queryByTestId('chain-guard-banner')).toBeNull();
  });

  it('stays quiet on the right network', () => {
    m.wrong = false;
    render(<ChainGuard />);
    expect(screen.queryByTestId('chain-guard-banner')).toBeNull();
  });
});
