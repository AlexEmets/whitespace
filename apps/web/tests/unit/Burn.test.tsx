import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BurnForecast, projectionGeometry, weeksToYearEnd } from '@/components/burn/BurnForecast';
import { BurnChart, BurnTable } from '@/components/burn/BurnSections';
import { BurnHistory, linePath, niceTicks, tickLabel } from '@/components/burn/BurnHistory';
import { BurnPage } from '@/components/burn/BurnPage';
import { WbtTabs } from '@/components/wbt/WbtTabs';
import { burnHistory, type Burn } from '@/lib/burn';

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
  // One burn on the 3rd of every month from Sep 2022 to Nov 2026, smaller each year.
  const PER_YEAR: Record<number, number> = { 2022: 1_500_000, 2023: 600_000, 2024: 500_000, 2025: 300_000, 2026: 50_000 };
  const MONTHLY: Burn[] = [];
  for (let y = 2022, m = 8; y < 2026 || m <= 10; m === 11 ? ((m = 0), y++) : m++) MONTHLY.push(burn(Date.UTC(y, m, 3) / 1000, PER_YEAR[y]!, MONTHLY.length + 1));
  const bars = () => screen.getAllByTestId('burn-bar');

  it('shows every month since the first burn, with no weekly view, and the latest month with a burn', () => {
    render(<BurnChart burns={MONTHLY} now={NOW} />);
    expect(bars()).toHaveLength(52);
    expect(screen.queryByTestId('burn-mode-week')).toBeNull();
    expect(screen.getByTestId('burn-detail')).toHaveTextContent('Nov 26');
    expect(screen.getByTestId('burn-detail')).toHaveTextContent('50,000 WBT');
    expect(screen.getByTestId('burn-range-label')).toHaveTextContent('Sep 22 – Dec 26');
    fireEvent.mouseEnter(bars()[0]!);
    expect(screen.getByTestId('burn-detail')).toHaveTextContent('1,500,000 WBT');
  });

  it('zooms to a year with its chip and rescales to the tallest bar in view, and back to all', () => {
    render(<BurnChart burns={MONTHLY} now={NOW} />);
    expect(screen.getByTestId('burn-tallest')).toHaveTextContent('1.50M WBT');
    fireEvent.click(screen.getByTestId('burn-year-2023'));
    expect(bars()).toHaveLength(12);
    expect(screen.getByTestId('burn-range-label')).toHaveTextContent('Jan 23 – Dec 23');
    expect(screen.getByTestId('burn-tallest')).toHaveTextContent('600.0K WBT');
    expect(screen.getByTestId('burn-detail')).toHaveTextContent('Dec 23');
    expect(screen.getByTestId('burn-year-2023')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('burn-year-all'));
    expect(bars()).toHaveLength(52);
  });

  it('moves either end with the keyboard, keeping at least three months in view', () => {
    render(<BurnChart burns={MONTHLY} now={NOW} />);
    const from = screen.getByTestId('burn-range-from');
    const to = screen.getByTestId('burn-range-to');
    fireEvent.keyDown(from, { key: 'End' });
    expect(bars()).toHaveLength(3);
    expect(screen.getByTestId('burn-range-label')).toHaveTextContent('Oct 26 – Dec 26');
    fireEvent.keyDown(to, { key: 'Home' });
    expect(bars()).toHaveLength(3);
    fireEvent.keyDown(from, { key: 'PageDown' });
    expect(bars()).toHaveLength(15);
    fireEvent.keyDown(to, { key: 'ArrowLeft' });
    expect(screen.getByTestId('burn-range-label')).toHaveTextContent('Oct 25 – Nov 26');
    fireEvent.keyDown(from, { key: 'Home' });
    expect(screen.getByTestId('burn-range-label')).toHaveTextContent('Sep 22 – Nov 26');
    expect(from).toHaveAttribute('aria-valuetext', 'Sep 22');
  });

  it("adds a month's dollars when there are prices", () => {
    render(<BurnChart burns={MONTHLY} now={NOW} priceAt={() => 2} />);
    expect(screen.getByTestId('burn-detail')).toHaveTextContent('$100,000');
  });
});

describe('<BurnTable>', () => {
  it('adds what each burn was worth on its day when there are prices', () => {
    render(<BurnTable burns={[burn(NOW - DAY, 31_244, 1)]} priceAt={() => 59.75} />);
    expect(screen.getByRole('columnheader', { name: 'Value then' })).toBeInTheDocument();
    expect(within(screen.getByTestId('burn-table')).getByText('$1,866,829')).toBeInTheDocument();
  });

  it('leaves the value column out without prices', () => {
    render(<BurnTable burns={[burn(NOW - DAY, 31_244, 1)]} />);
    expect(screen.queryByRole('columnheader', { name: 'Value then' })).toBeNull();
  });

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
      prices: [[NOW - NOW % DAY - 600 * DAY, 2]],
      priceNow: 10,
    };
    render(<BurnPage />);
    expect(screen.getByTestId('burn-total')).toHaveTextContent('2.34MWBT');
    // 78 burns of 30K at $2, and all 2.34M at $10 today.
    expect(screen.getByTestId('burn-spent')).toHaveTextContent('$4.68M');
    expect(screen.getByTestId('burn-worth')).toHaveTextContent('$23.4M');
    expect(screen.getByTestId('burn-worth')).toHaveTextContent('at $10.00 per WBT');
    expect(screen.getByTestId('burn-last')).toHaveTextContent('$60,000');
    expect(screen.getByTestId('history-readout')).toHaveTextContent('2,340,000 WBT');
    expect(screen.queryByTestId('burn-oneoff')).toBeNull();
    expect(screen.getByTestId('burn-pace')).toHaveTextContent('30.0KWBT / week');
    expect(screen.getByTestId('burn-last')).toHaveTextContent('30,000WBT');
    expect(screen.getByTestId('burn-forecast')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /0xd77d…8f0c/ })).toHaveAttribute('href', 'https://etherscan.io/address/0xd77d461d51d356569ee281795Afd5eb62e2e8f0c');
  });

  it("counts only the burns WhiteBIT lists, and names the one-off it leaves out", () => {
    snap.value = {
      updatedAt: NOW,
      burns: [
        { at: NOW - DAY, amount: (30_000n * WBT).toString(), txHash: hash(1) },
        { at: NOW - 100 * DAY, amount: (53_000_000n * WBT).toString(), txHash: '0xc36d68c68f87a9704d3121c1c5ddc0f7f2cdb148aeba6c6fab5e862fd7eaa1b8' },
      ],
      burner: null,
      prices: null,
      priceNow: null,
    };
    render(<BurnPage />);
    expect(screen.getByTestId('burn-total')).toHaveTextContent('30.0KWBT');
    expect(screen.getByTestId('burn-total')).toHaveTextContent('in 1 burn since');
    const note = screen.getByTestId('burn-oneoff');
    expect(note).toHaveTextContent('one-off burn of 53,000,000 WBT');
    expect(note).toHaveTextContent('With them, 53.03M WBT has gone to the zero address.');
    expect(within(note).getByRole('link')).toHaveAttribute('href', 'https://etherscan.io/tx/0xc36d68c68f87a9704d3121c1c5ddc0f7f2cdb148aeba6c6fab5e862fd7eaa1b8');
  });

  it('gives the dollar tiles a dash with its reason when the prices fail, and keeps the rest', () => {
    snap.value = { updatedAt: NOW, burns: [{ at: NOW - DAY, amount: (5n * WBT).toString(), txHash: hash(1) }], burner: null, prices: null, priceNow: null };
    render(<BurnPage />);
    expect(within(screen.getByTestId('burn-spent')).getByTestId('honest-dash')).toHaveAttribute('title', 'Not available: WBT prices from WhiteBIT could not be loaded');
    expect(within(screen.getByTestId('burn-worth')).getByTestId('honest-dash')).toBeInTheDocument();
    expect(screen.getByTestId('burn-total')).toHaveTextContent('5WBT');
    expect(screen.getByTestId('history-mode-usd')).toBeDisabled();
  });

  it('says a forecast needs twelve weeks when the history is shorter', () => {
    snap.value = { updatedAt: NOW, burns: [{ at: NOW - DAY, amount: (5n * WBT).toString(), txHash: hash(1) }], burner: null, prices: null, priceNow: null };
    render(<BurnPage />);
    expect(screen.getByText('A forecast needs twelve weeks of burns.')).toBeInTheDocument();
  });

  it('gives each figure a dash with its reason when the history fails to load', () => {
    snap.error = new Error('503');
    render(<BurnPage />);
    expect(within(screen.getByTestId('burn-total')).getByTestId('honest-dash')).toHaveAttribute('title', 'Not available: the burn history could not be loaded');
  });
});

describe('burn history chart maths', () => {
  it('puts gridlines on round values from zero up past the top', () => {
    expect(niceTicks(81_868_915)).toEqual([0, 25_000_000, 50_000_000, 75_000_000, 100_000_000]);
    expect(niceTicks(1_196_210_368)).toEqual([0, 500_000_000, 1_000_000_000, 1_500_000_000]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });

  it('labels the axis compactly', () => {
    expect(tickLabel(25_000_000, false)).toBe('25M');
    expect(tickLabel(1_500_000_000, true)).toBe('$1.5B');
    expect(tickLabel(250_000, true)).toBe('$250K');
    expect(tickLabel(0, false)).toBe('0');
  });

  it('draws a line with zero at the bottom and the top value at the top', () => {
    expect(linePath([0, 50, 100], 100, 200, 100)).toBe('M0 100 L100 50 L200 0');
  });
});

describe('<BurnHistory>', () => {
  const D0 = Date.UTC(2026, 0, 1) / 1000;
  const burns = [burn(D0 + 3600, 10, 1), burn(D0 + 20 * DAY, 5, 2)];
  const points = burnHistory(burns, [[D0, 2], [D0 + 20 * DAY, 4]], D0 + 30 * DAY);

  it('reads the latest day until another is picked, then goes back a week per arrow key', () => {
    render(<BurnHistory points={points} />);
    expect(screen.getByTestId('history-readout')).toHaveTextContent('31 Jan 2026');
    expect(screen.getByTestId('history-wbt')).toHaveTextContent('15 WBT');
    expect(screen.getByTestId('history-spent')).toHaveTextContent('$40');
    expect(screen.getByTestId('history-worth')).toHaveTextContent('$60');
    const plot = screen.getByTestId('history-plot');
    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    expect(screen.getByTestId('history-readout')).toHaveTextContent('17 Jan 2026');
    expect(screen.getByTestId('history-wbt')).toHaveTextContent('10 WBT');
    expect(screen.getByTestId('history-worth')).toHaveTextContent('$20');
    fireEvent.keyDown(plot, { key: 'Home' });
    expect(screen.getByTestId('history-readout')).toHaveTextContent('01 Jan 2026');
    fireEvent.keyDown(plot, { key: 'End' });
    expect(screen.getByTestId('history-readout')).toHaveTextContent('31 Jan 2026');
  });

  it('switches the line to dollars, with the worth-that-day line beside it', () => {
    render(<BurnHistory points={points} />);
    expect(screen.queryByTestId('history-worth-line')).toBeNull();
    fireEvent.click(screen.getByTestId('history-mode-usd'));
    expect(screen.getByTestId('history-mode-usd')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('history-worth-line')).toBeInTheDocument();
  });

  it('stays in WBT when there are no prices', () => {
    render(<BurnHistory points={burnHistory(burns, null, D0 + 30 * DAY)} />);
    expect(screen.getByTestId('history-mode-usd')).toBeDisabled();
    expect(screen.queryByTestId('history-spent')).toBeNull();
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
