import { describe, expect, it } from 'vitest';
import {
  ONE_OFF_BURNS,
  burnHistory,
  burnPace,
  burnTotals,
  burnValueUsd,
  compactUsd,
  compactWbt,
  cumulativeBurns,
  forecastBurns,
  formatBurnWbt,
  formatUsd,
  monthlyBurns,
  parseBlockscoutBurns,
  priceIndex,
  splitBurns,
  weeklyBurns,
  type Burn,
} from '@/lib/burn';

const WBT = 10n ** 8n;
const DAY = 86_400;
const WEEK = 7 * DAY;
const NOW = Date.UTC(2026, 11, 8, 12) / 1000;
const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as const;
const burn = (at: number, wbt: number, n = at): Burn => ({ at, amount: BigInt(wbt) * WBT, txHash: hash(n), from: '0xd77d' });

describe('parseBlockscoutBurns', () => {
  const item = (to: string, value = '3124400000000', over: Record<string, unknown> = {}) => ({
    timestamp: '2026-11-30T12:25:23.000000Z',
    transaction_hash: '0x0ce182299c0516df4ce5bd5beef9ca2f437fbfa0719c06860c295b91bf514e4f',
    from: { hash: '0xd77d461d51d356569ee281795Afd5eb62e2e8f0c' },
    to: { hash: to },
    total: { value, decimals: '8' },
    ...over,
  });

  it('reads a transfer to the zero address as a burn: 31,244 WBT on 30 Nov 2026', () => {
    expect(parseBlockscoutBurns([item('0x0000000000000000000000000000000000000000')])).toEqual([
      {
        at: Date.UTC(2026, 10, 30, 12, 25, 23) / 1000,
        amount: 31_244n * WBT,
        txHash: '0x0ce182299c0516df4ce5bd5beef9ca2f437fbfa0719c06860c295b91bf514e4f',
        from: '0xd77d461d51d356569ee281795Afd5eb62e2e8f0c',
      },
    ]);
  });

  it('skips transfers elsewhere, other decimals and anything malformed', () => {
    const zero = '0x0000000000000000000000000000000000000000';
    expect(
      parseBlockscoutBurns([
        item('0x00000000000000000000000000000000000000aa'),
        item(zero, '12.5'),
        item(zero, '1', { total: { value: '1', decimals: '18' } }),
        item(zero, '1', { timestamp: 'never' }),
        item(zero, '1', { transaction_hash: '0x12' }),
        { to: null },
        null,
      ]),
    ).toEqual([]);
    expect(parseBlockscoutBurns('nope')).toEqual([]);
  });
});

describe('formatting', () => {
  it('shows whole WBT from 1,000 and for round amounts, two decimals otherwise', () => {
    expect(formatBurnWbt(31_244n * WBT)).toBe('31,244');
    expect(formatBurnWbt(512n * WBT + WBT / 2n)).toBe('512.50');
    expect(formatBurnWbt(7n * WBT)).toBe('7');
  });

  it('compacts large figures for tiles and axes', () => {
    expect(compactWbt(134_868_916n * WBT)).toBe('134.9M');
    expect(compactWbt(2_422_333n * WBT)).toBe('2.42M');
    expect(compactWbt(33_411n * WBT)).toBe('33.4K');
    expect(compactWbt(512n * WBT)).toBe('512');
  });
});

describe('burnTotals', () => {
  it('sums every burn, this year’s and names the first and the last', () => {
    const burns = [burn(NOW - DAY, 30), burn(Date.UTC(2025, 5, 1) / 1000, 100), burn(Date.UTC(2026, 0, 1) / 1000, 10)];
    const t = burnTotals(burns, NOW);
    expect(t.total).toBe(140n * WBT);
    expect(t.thisYear).toBe(40n * WBT);
    expect(t.count).toBe(3);
    expect(t.first!.amount).toBe(100n * WBT);
    expect(t.last!.at).toBe(NOW - DAY);
  });

  it('has nothing to name without burns', () => {
    expect(burnTotals([], NOW)).toMatchObject({ total: 0n, count: 0, first: null, last: null });
  });
});

describe('weeklyBurns', () => {
  it('buckets burns into weeks ending now, oldest first, a boundary in the later week', () => {
    const weeks = weeklyBurns([burn(NOW - 1, 5), burn(NOW - WEEK, 7), burn(NOW - WEEK - 1, 9), burn(NOW - 3 * WEEK - 1, 99)], NOW, 3);
    expect(weeks.map((w) => [w.total / WBT, w.count])).toEqual([[0n, 0], [9n, 1], [12n, 2]]);
    expect(weeks[2]!.end).toBe(NOW);
  });
});

describe('monthlyBurns', () => {
  it('runs calendar months from the first burn to now, empty months included', () => {
    const months = monthlyBurns([burn(Date.UTC(2026, 8, 30, 23) / 1000, 1), burn(Date.UTC(2026, 10, 1) / 1000, 2), burn(Date.UTC(2026, 10, 20) / 1000, 3)], NOW);
    expect(months.map((m) => new Date(m.start * 1000).toISOString().slice(0, 7))).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    expect(months.map((m) => m.total / WBT)).toEqual([1n, 0n, 5n, 0n]);
    expect(months[2]!.count).toBe(2);
  });

  it('is empty without burns', () => {
    expect(monthlyBurns([], NOW)).toEqual([]);
  });
});

describe('cumulativeBurns', () => {
  it('runs the total up in time order', () => {
    expect(cumulativeBurns([burn(30, 3), burn(10, 1), burn(20, 2)]).map((p) => [p.at, p.total / WBT])).toEqual([[10, 1n], [20, 3n], [30, 6n]]);
  });
});

describe('burnPace', () => {
  // A year of history, then 12 weeks of 10, 20 and 30 thousand in blocks of four.
  const history = [
    burn(NOW - 52 * WEEK, 1),
    ...Array.from({ length: 12 }, (_, i) => burn(NOW - (12 - i) * WEEK + DAY, i < 4 ? 10_000 : i < 8 ? 20_000 : 30_000, i + 1)),
  ];

  it('averages the last 12 weeks and brackets it with the slowest and fastest four', () => {
    expect(burnPace(history, NOW)).toEqual({ perWeek: 20_000n * WBT, low: 10_000n * WBT, high: 30_000n * WBT });
  });

  it('has no pace before there are 12 weeks of history', () => {
    expect(burnPace([burn(NOW - 5 * WEEK, 100)], NOW)).toBeNull();
    expect(burnPace([], NOW)).toBeNull();
  });
});

describe('forecastBurns', () => {
  const pace = { perWeek: 33_411n * WBT, low: 30_000n * WBT, high: 36_000n * WBT };

  it('projects whole weeks ahead at the average pace and its range', () => {
    const f = forecastBurns(134_868_916n * WBT, pace, NOW, NOW + 52 * WEEK + 3 * DAY);
    expect(f.weeks).toBe(52);
    expect(f.more).toBe(1_737_372n * WBT);
    expect(f.moreLow).toBe(1_560_000n * WBT);
    expect(f.moreHigh).toBe(1_872_000n * WBT);
    expect(f.totalThen).toBe(136_606_288n * WBT);
  });

  it('adds nothing for a date that has passed', () => {
    expect(forecastBurns(10n, pace, NOW, NOW - WEEK)).toMatchObject({ weeks: 0, more: 0n, totalThen: 10n });
  });
});

describe('splitBurns', () => {
  it("sets apart the transfers WhiteBIT's burn history does not list, so the totals match it", () => {
    const [big, test] = Object.keys(ONE_OFF_BURNS) as Array<`0x${string}`>;
    const regular = burn(NOW - DAY, 31_244, 1);
    const oneOff = { ...burn(NOW - 400 * DAY, 53_000_000), txHash: big!.toUpperCase().replace('0X', '0x') as `0x${string}` };
    const tiny = { ...burn(NOW - 401 * DAY, 1), txHash: test! };
    const split = splitBurns([regular, oneOff, tiny]);
    expect(split.regular).toEqual([regular]);
    expect(split.oneOff).toEqual([oneOff, tiny]);
  });

  it('names the 53M one-off and the 1 WBT test before it', () => {
    expect(Object.keys(ONE_OFF_BURNS)).toEqual([
      '0xc36d68c68f87a9704d3121c1c5ddc0f7f2cdb148aeba6c6fab5e862fd7eaa1b8',
      '0x86e272c09b3f17d0b1b9349c2361957f647dbe0dd8c89cec7f5e7febc12c8ad2',
    ]);
  });
});

describe('priceIndex', () => {
  const D0 = Date.UTC(2026, 10, 1) / 1000;
  const at = priceIndex([
    [D0 + 2 * DAY, 30],
    [D0, 10],
    [D0 + DAY, 20],
  ]);

  it("gives a moment the price of its UTC day", () => {
    expect(at(D0 + DAY + 3600)).toBe(20);
    expect(at(D0 + 2 * DAY - 1)).toBe(20);
  });

  it('falls back to the nearest day with a price: earlier first, else the first one', () => {
    expect(at(D0 + 9 * DAY)).toBe(30);
    expect(at(D0 - 5 * DAY)).toBe(10);
  });

  it('has nothing without prices', () => {
    expect(priceIndex([])(D0)).toBeNull();
  });
});

describe('dollar figures', () => {
  it('values a burn at a price per WBT', () => {
    expect(burnValueUsd(31_244n * WBT, 59.75)).toBeCloseTo(1_866_829, 0);
    expect(burnValueUsd(50_000_000n, 2)).toBe(1);
  });

  it('prints dollars whole and compact', () => {
    expect(formatUsd(1_866_767.4)).toBe('$1,866,767');
    expect(compactUsd(1_180_930_656)).toBe('$1.18B');
    expect(compactUsd(612_400_000)).toBe('$612M');
    expect(compactUsd(52_340_000)).toBe('$52.3M');
    expect(compactUsd(5_220_000)).toBe('$5.22M');
    expect(compactUsd(31_200)).toBe('$31.2K');
    expect(compactUsd(512.4)).toBe('$512');
  });
});

describe('burnHistory', () => {
  const D0 = Date.UTC(2026, 10, 1) / 1000;
  const burns = [burn(D0 + 2 * DAY + 600, 5, 2), burn(D0 + 3600, 10, 1)];
  const prices: Array<[number, number]> = [
    [D0, 2],
    [D0 + DAY, 3],
    [D0 + 2 * DAY, 4],
    [D0 + 3 * DAY, 5],
  ];

  it('runs a day at a time from the first burn to now: burned, its value when burned, and its worth that day', () => {
    const h = burnHistory(burns, prices, D0 + 3 * DAY + 60);
    expect(h.map((p) => p.day)).toEqual([D0, D0 + DAY, D0 + 2 * DAY, D0 + 3 * DAY]);
    expect(h.map((p) => p.wbt)).toEqual([10n * WBT, 10n * WBT, 15n * WBT, 15n * WBT]);
    expect(h.map((p) => p.spent)).toEqual([20, 20, 40, 40]);
    expect(h.map((p) => p.worth)).toEqual([20, 30, 60, 75]);
  });

  it('keeps the WBT line and leaves the dollars out when there are no prices', () => {
    const h = burnHistory(burns, null, D0 + 2 * DAY + 700);
    expect(h.map((p) => p.wbt)).toEqual([10n * WBT, 10n * WBT, 15n * WBT]);
    expect(h.every((p) => p.spent === null && p.worth === null)).toBe(true);
  });

  it('is empty without burns', () => {
    expect(burnHistory([], prices, NOW)).toEqual([]);
  });
});
