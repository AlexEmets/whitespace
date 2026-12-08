import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseEther } from 'viem';
import { SoulCalculator, sliderToWbt, wbtToSlider } from '@/components/souls/SoulCalculator';
import { ClaimsChart, LevelTable, RecentClaims, SoulLeaderboard, SoulStats } from '@/components/souls/SoulsSections';
import type { SoulsSnapshot } from '@/lib/soulsData';

const RATES = [0n, 1_053_578_705n, 1_053_588_519n, 1_053_600_000n, 1_053_700_000n, 1_054_000_000n, 1_055_237_112n, 1_057_000_000n, 1_061_000_000n, 1_068_000_000n, 1_078_063_582n, 1_151_063_100n, 1_342_270_810n];
const e = (n: string) => parseEther(n).toString();

const SNAPSHOT: SoulsSnapshot = {
  updatedAt: 1_800_000_000,
  totals: { souls: '22058', earning: 1037, totalHold: e('3676158.78'), pool: e('671986.19') },
  rates: RATES.map((p, level) => ({ level, min: '0', max: level < 12 ? '1' : null, percent: p.toString() })),
  leaderboard: Array.from({ length: 15 }, (_, i) => ({ rank: i + 1, soulId: String(100 + i), hold: e(String(900_000 - i)), level: 10, unclaimed: i === 0 ? '0' : e('9760.68') })),
  recentClaims: [{ soulId: '677', amount: e('1.773487479'), at: 1_800_000_000 - 3 * 3_600, txHash: `0x${'94'.repeat(32)}` }],
  weekly: [
    { start: 1, total: e('43.8'), count: 5 },
    { start: 2, total: e('11586'), count: 52 },
  ],
  claimed30d: e('19912.78'),
};

describe('<SoulStats>', () => {
  it('shows the programme in five numbers', () => {
    render(<SoulStats snapshot={SNAPSHOT} reason="" />);
    expect(screen.getByTestId('souls-total')).toHaveTextContent('22,058');
    expect(screen.getByTestId('souls-earning')).toHaveTextContent('1,037');
    expect(screen.getByTestId('souls-hold')).toHaveTextContent('3.7MWBT');
    expect(screen.getByTestId('souls-pool')).toHaveTextContent('672.0KWBT');
    expect(screen.getByTestId('souls-claimed30')).toHaveTextContent('19.9KWBT');
  });

  it('gives every number a dash with its reason when the data is missing', () => {
    render(<SoulStats snapshot={{ ...SNAPSHOT, totals: null, claimed30d: null }} reason="the SoulDrop data could not be loaded" />);
    for (const id of ['souls-total', 'souls-earning', 'souls-hold', 'souls-pool', 'souls-claimed30']) {
      expect(within(screen.getByTestId(id)).getByTestId('honest-dash')).toHaveAttribute('title', 'Not available: the SoulDrop data could not be loaded');
    }
  });
});

describe('<LevelTable>', () => {
  it('lists levels 1 to 12 with their rate, and marks the looked-up soul’s level', () => {
    render(<LevelTable rates={SNAPSHOT.rates} current={2} />);
    const rows = within(screen.getByTestId('souls-levels')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(12);
    expect(rows[1]).toHaveAttribute('data-current', 'true');
    expect(rows[1]).toHaveTextContent('you');
    expect(rows[11]).toHaveTextContent('1.342%');
    expect(rows[0]).not.toHaveAttribute('data-current');
  });
});

describe('<ClaimsChart>', () => {
  it('draws a bar a week and says why it starts late when history is short', () => {
    render(<ClaimsChart weekly={SNAPSHOT.weekly} full={12} />);
    expect(screen.getByTestId('souls-chart').children).toHaveLength(2);
    expect(screen.getByText(/history starts when Whitechain moved to L2/)).toBeInTheDocument();
  });

  it('adds no note when every week is there', () => {
    render(<ClaimsChart weekly={SNAPSHOT.weekly} full={2} />);
    expect(screen.queryByText(/history starts/)).toBeNull();
  });
});

describe('<SoulLeaderboard>', () => {
  it('shows ten holders and unfolds to all', () => {
    render(<SoulLeaderboard rows={SNAPSHOT.leaderboard} />);
    const rows = () => within(screen.getByTestId('souls-leaderboard')).getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(10);
    expect(rows()[0]).toHaveTextContent('900,000');
    expect(rows()[0]).toHaveTextContent(/0$/);
    fireEvent.click(screen.getByTestId('souls-leaderboard-toggle'));
    expect(rows()).toHaveLength(15);
  });
});

describe('<RecentClaims>', () => {
  it('lists each claim with its amount, age and transaction', () => {
    render(<RecentClaims claims={SNAPSHOT.recentClaims} now={SNAPSHOT.updatedAt} />);
    const item = within(screen.getByTestId('souls-recent')).getByRole('listitem');
    expect(item).toHaveTextContent('Soul #677');
    expect(item).toHaveTextContent('+1.77 WBT');
    expect(within(item).getByRole('link')).toHaveTextContent('3 h ago');
    expect(within(item).getByRole('link')).toHaveAttribute('href', `https://explorer.whitechain.io/tx/0x${'94'.repeat(32)}`);
  });
});

describe('<SoulCalculator>', () => {
  it('maps the slider on a log scale from 10 WBT to 10 million', () => {
    expect(sliderToWbt(0)).toBe(10);
    expect(sliderToWbt(1000)).toBe(10_000_000);
    expect(wbtToSlider(1000)).toBe(333);
    expect(wbtToSlider(5)).toBe(0);
    expect(wbtToSlider(1e9)).toBe(1000);
  });

  it('turns a typed hold into its level and reward', () => {
    render(<SoulCalculator rates={RATES} start={null} />);
    fireEvent.change(screen.getByTestId('calc-amount'), { target: { value: '200' } });
    expect(screen.getByTestId('calc-level')).toHaveTextContent('2');
    expect(screen.getByTestId('calc-month')).toHaveTextContent('2.11 WBT');
    expect(screen.getByText(/1,300 WBT more reaches level 3/)).toBeInTheDocument();
  });

  it('says nothing is paid under 10 WBT, and when the top level is reached', () => {
    render(<SoulCalculator rates={RATES} start={null} />);
    fireEvent.change(screen.getByTestId('calc-amount'), { target: { value: '9' } });
    expect(screen.getByTestId('calc-level')).toHaveTextContent('0');
    expect(screen.getByText(/Under 10 WBT nothing is paid/)).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('calc-slider'), { target: { value: '1000' } });
    expect(screen.getByTestId('calc-level')).toHaveTextContent('12');
    expect(screen.getByText(/This is the top level/)).toBeInTheDocument();
  });

  it('starts from a looked-up soul’s hold', () => {
    render(<SoulCalculator rates={RATES} start={parseEther('200')} />);
    expect(screen.getByTestId('calc-amount')).toHaveValue('200');
  });

  it('shows dashes until the rates arrive', () => {
    render(<SoulCalculator rates={null} start={null} />);
    expect(screen.getByTestId('calc-month')).toHaveTextContent('—');
  });
});
