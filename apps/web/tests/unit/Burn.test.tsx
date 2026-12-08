import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BurnForecast, projectionGeometry, weeksToYearEnd } from '@/components/burn/BurnForecast';
import { BurnChart, BurnTable } from '@/components/burn/BurnSections';
import { BurnPage } from '@/components/burn/BurnPage';
import { WbtTabs } from '@/components/wbt/WbtTabs';
import type { Burn } from '@/lib/burn';

const WBT = 10n ** 8n;
const DAY = 86_400;
const WEEK = 7 * DAY;
const NOW = Date.UTC(2026, 11, 8, 12) / 1000;
const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as const;
const burn = (at: number, wbt: number, n: number): Burn => ({ at, amount: BigInt(wbt) * WBT, txHash: hash(n), from: '' });

const nav = vi.hoisted(() => ({ pathname: '/burn' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const snap = vi.hoisted(() => ({ value: null as unknown, error: null as Error | null }));
vi.mock('@/hooks/useBurnSnapshot', () => ({ useBurnSnapshot: () => ({ snapshot: snap.value, error: snap.error, loading: false }) }));

// A year and a half of weekly 30K burns, newest first, like the API sends.
const HISTORY: Burn[] = Array.from({ length: 78 }, (_, i) => burn(NOW - i * WEEK - DAY, 30_000, i + 1));

beforeEach(() => {
  nav.pathname = '/burn';
  snap.value = null;
  snap.error = null;
});

describe('weeksToYearEnd', () => {
  it('counts whole weeks to 31 December, at least one', () => {
    expect(weeksToYearEnd(NOW, 2027)).toBe(55);
    expect(weeksToYearEnd(Date.UTC(2026, 11, 30) / 1000, 2026)).toBe(1);
  });
});

describe('projectionGeometry', () => {
  it('starts at the total when the window opens and runs to the fast-pace total at the top', () => {
    const history = [
      { at: 0, total: 100n * WBT },
      { at: 50, total: 150n * WBT },
      { at: 80, total: 200n * WBT },
    ];
    const g = projectionGeometry(history, 40, 100, 200, { now: 200n * WBT, then: 250n * WBT, low: 225n * WBT, high: 300n * WBT }, 160, 200);
    // y runs from 100 (the total at t=40) at the bottom to 300 at the top; x from t=40 to t=200.
    expect(g.line).toBe('M0 200 H10 V150 H40 V100 H60');
    expect(g.projection).toBe('M60 100 L160 50');
    expect(g.cone).toBe('M60 100 L160 0 L160 75 Z');
    expect(g.nowX).toBe(60);
    expect(g.base).toBe(100n * WBT);
  });
});

describe('<BurnForecast>', () => {
  const pace = { perWeek: 33_411n * WBT, low: 24_000n * WBT, high: 44_000n * WBT };

  it('projects to the end of next year by default, with the range and the total then', () => {
    render(<BurnForecast history={[{ at: NOW - 400 * DAY, total: 134_000_000n * WBT }]} total={134_868_916n * WBT} pace={pace} now={NOW} />);
    expect(screen.getByTestId('forecast-more')).toHaveTextContent('+1.84M WBT');
    expect(screen.getByTestId('forecast-range')).toHaveTextContent('1.32M to 2.42M');
    expect(screen.getByTestId('forecast-total')).toHaveTextContent('136.7M WBT');
  });

  it('moves with the presets and the slider', () => {
    render(<BurnForecast history={[]} total={0n} pace={pace} now={NOW} />);
    fireEvent.click(screen.getByTestId('forecast-preset-156'));
    expect(screen.getByTestId('forecast-more')).toHaveTextContent('+5.21M WBT');
    fireEvent.change(screen.getByTestId('forecast-slider'), { target: { value: '1' } });
    expect(screen.getByTestId('forecast-more')).toHaveTextContent('+33.4K WBT');
  });
});

describe('<BurnChart>', () => {
  it('shows the latest week with a burn until a bar is picked, then that bar', () => {
    const burns = [burn(NOW - 10 * DAY, 31_244, 1), burn(NOW - 3 * WEEK, 20_000, 2)];
    render(<BurnChart burns={burns} now={NOW} />);
    expect(screen.getByTestId('burn-detail')).toHaveTextContent('31,244 WBT');
    expect(screen.getAllByTestId('burn-bar')).toHaveLength(26);
    fireEvent.mouseEnter(screen.getAllByTestId('burn-bar').find((b) => b.getAttribute('aria-label')?.includes('20,000'))!);
    expect(screen.getByTestId('burn-detail')).toHaveTextContent('20,000 WBT');
  });

  it('switches to calendar months', () => {
    render(<BurnChart burns={[burn(Date.UTC(2026, 8, 3) / 1000, 5, 1)]} now={NOW} />);
    fireEvent.click(screen.getByTestId('burn-mode-month'));
    expect(screen.getAllByTestId('burn-bar')).toHaveLength(4);
    expect(screen.getByTestId('burn-mode-month')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('<BurnTable>', () => {
  it('lists the latest 15 burns linked to Etherscan, and unfolds to all', () => {
    render(<BurnTable burns={HISTORY} />);
    const rows = () => within(screen.getByTestId('burn-table')).getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(15);
    expect(within(rows()[0]!).getByRole('link')).toHaveAttribute('href', `https://etherscan.io/tx/${hash(1)}`);
    fireEvent.click(screen.getByTestId('burn-table-toggle'));
    expect(rows()).toHaveLength(78);
  });
});

describe('<BurnPage>', () => {
  it('sums the history into tiles and forecasts from it', () => {
    snap.value = {
      updatedAt: NOW,
      burns: HISTORY.map((b) => ({ at: b.at, amount: b.amount.toString(), txHash: b.txHash })),
      burner: '0xd77d461d51d356569ee281795Afd5eb62e2e8f0c',
    };
    render(<BurnPage />);
    expect(screen.getByTestId('burn-total')).toHaveTextContent('2.34MWBT');
    expect(screen.getByTestId('burn-pace')).toHaveTextContent('30.0KWBT / week');
    expect(screen.getByTestId('burn-last')).toHaveTextContent('30,000WBT');
    expect(screen.getByTestId('burn-forecast')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /0xd77d…8f0c/ })).toHaveAttribute('href', 'https://etherscan.io/address/0xd77d461d51d356569ee281795Afd5eb62e2e8f0c');
  });

  it('says a forecast needs twelve weeks when the history is shorter', () => {
    snap.value = { updatedAt: NOW, burns: [{ at: NOW - DAY, amount: (5n * WBT).toString(), txHash: hash(1) }], burner: null };
    render(<BurnPage />);
    expect(screen.getByText('A forecast needs twelve weeks of burns.')).toBeInTheDocument();
  });

  it('gives each figure a dash with its reason when the history fails to load', () => {
    snap.error = new Error('503');
    render(<BurnPage />);
    expect(within(screen.getByTestId('burn-total')).getByTestId('honest-dash')).toHaveAttribute('title', 'Not available: the burn history could not be loaded');
  });
});

describe('<WbtTabs>', () => {
  it('links both pages and marks the one open', () => {
    render(<WbtTabs />);
    expect(screen.getByTestId('wbt-tab-burn')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('wbt-tab-souls')).not.toHaveAttribute('aria-current');
    expect(screen.getByTestId('wbt-tab-souls')).toHaveAttribute('href', '/souls');
  });
});
