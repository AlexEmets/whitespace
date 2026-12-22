import { describe, expect, it } from 'vitest';
import { parseEther } from 'viem';
import {
  MAX_LEVEL,
  MIN_HOLD,
  claimErrorMessage,
  decodeHoldValue,
  formatAgo,
  formatCountdown,
  formatPeriodRate,
  formatWbt,
  formatYearlyRate,
  levelFromAmount,
  levelRange,
  parseExplorerClaims,
  periodProgress,
  parseSoulQuery,
  periodReward,
  soulStatus,
  summarizeHolders,
  weeklyClaimTotals,
  type SoulInfo,
} from '@/lib/souls';

const wbt = (n: string) => parseEther(n);

describe('levelFromAmount — HoldAmount.levelFromAmount, transcribed', () => {
  it('starts earning at exactly 10 WBT', () => {
    expect(levelFromAmount(wbt('9.999999999999999999'))).toBe(0);
    expect(levelFromAmount(wbt('10'))).toBe(1);
    expect(MIN_HOLD).toBe(wbt('10'));
  });

  it('moves up a level on each floor the contract names, and not a wei before', () => {
    const floors: Array<[string, number]> = [
      ['200', 2], ['1500', 3], ['4000', 4], ['10000', 5], ['16000', 6], ['30000', 7],
      ['60000', 8], ['100000', 9], ['160000', 10], ['2000000', 11], ['6000000', 12],
    ];
    for (const [floor, level] of floors) {
      expect(levelFromAmount(wbt(floor)), floor).toBe(level);
      expect(levelFromAmount(wbt(floor) - 1n), `${floor} - 1 wei`).toBe(level - 1);
    }
  });

  it('tops out at level 12', () => {
    expect(levelFromAmount(wbt('400000000'))).toBe(12);
    expect(MAX_LEVEL).toBe(12);
  });
});

describe('levelRange', () => {
  it('is the floor of a level up to the next floor, open-ended at the top', () => {
    expect(levelRange(1)).toEqual({ min: wbt('10'), max: wbt('200') });
    expect(levelRange(12)).toEqual({ min: wbt('6000000'), max: null });
  });
});

describe('decodeHoldValue', () => {
  it('reads the bytes20 attribute as the wei it holds', () => {
    // The live value for soul #1337 on mainnet: 200 WBT.
    expect(decodeHoldValue('0x00000000000000000000000ad78ebc5ac6200000')).toBe(wbt('200'));
  });
});

describe('rates', () => {
  it('shows a 9-decimal percent per period to three places, and a simple yearly figure', () => {
    expect(formatPeriodRate(1053588519n)).toBe('1.054%');
    expect(formatPeriodRate(1342270810n)).toBe('1.342%');
    expect(formatYearlyRate(1053588519n)).toBe('12.8%');
  });

  it('pays what the contract pays: 200 WBT at level 2 earn 2.107177038 WBT a period', () => {
    // SoulDrop.calculateRewardSince(now - PERIOD, 200 WBT, 0) on mainnet returned 2.107177038.
    expect(periodReward(wbt('200'), 1053588519n)).toBe(wbt('2.107177038'));
  });
});

describe('soulStatus', () => {
  const base: SoulInfo = {
    soulId: 1337n,
    holdWbtAmount: wbt('200'),
    holdLevel: 2n,
    availableUnclaimedReward: 0n,
    nextRewardAt: 1_798_578_678n,
    nextRewardCountdown: 1_000n,
  };

  it('has no soul for a wallet the registry does not know', () => {
    expect(soulStatus({ ...base, soulId: 0n }, true)).toBe('no-soul');
  });

  it('cannot claim without KYC, even with a reward waiting', () => {
    expect(soulStatus({ ...base, availableUnclaimedReward: 1n }, false)).toBe('not-verified');
  });

  it('can claim whenever a reward is there, even under the 10 WBT minimum', () => {
    expect(soulStatus({ ...base, availableUnclaimedReward: 1n }, true)).toBe('claimable');
    expect(soulStatus({ ...base, holdWbtAmount: 0n, availableUnclaimedReward: 5n }, true)).toBe('claimable');
  });

  it('earns nothing under 10 WBT, and waits for the period above it', () => {
    expect(soulStatus({ ...base, holdWbtAmount: MIN_HOLD - 1n }, true)).toBe('below-min');
    expect(soulStatus({ ...base, holdWbtAmount: MIN_HOLD }, true)).toBe('waiting');
  });
});

describe('claimErrorMessage', () => {
  it('turns each SoulDrop revert into a sentence a holder can act on', () => {
    const revert = (reason: string) => ({ shortMessage: `The contract function "claim" reverted with the following reason:\n${reason}` });
    expect(claimErrorMessage(revert('SoulDrop: sender is not present in souls registry'))).toBe('This wallet is not linked to a WB Soul.');
    expect(claimErrorMessage(revert('SoulDrop: soul is not verified'))).toMatch(/not verified/);
    expect(claimErrorMessage(revert('SoulDrop: nothing to claim'))).toBe('There is nothing to claim yet.');
    expect(claimErrorMessage(revert('Pausable: paused'))).toMatch(/paused/);
  });

  it('finds the reason however deep the error wraps it', () => {
    expect(claimErrorMessage({ message: 'outer', cause: { message: 'mid', cause: { message: 'insufficient funds for gas' } } })).toMatch(/fee/);
  });

  it('says the holder cancelled when the wallet rejected', () => {
    expect(claimErrorMessage({ name: 'UserRejectedRequestError' })).toBe('You cancelled the transaction in your wallet.');
    expect(claimErrorMessage({ message: 'x', cause: { code: 4001 } })).toBe('You cancelled the transaction in your wallet.');
  });

  it('never shows a raw dump for anything else', () => {
    expect(claimErrorMessage(new Error('HTTP request failed. Status: 502 URL: https://rpc…'))).toBe(
      'The claim did not go through. Nothing was sent; try again in a moment.',
    );
    expect(claimErrorMessage(null)).toMatch(/did not go through/);
  });
});

const log = (soulId: string, amount: string, at: string, hash = `0x${'ab'.repeat(32)}`) => ({
  transaction_hash: hash,
  block_timestamp: at,
  decoded: {
    method_call: 'Claimed(uint256 indexed soulId, uint256 amount)',
    parameters: [
      { name: 'soulId', value: soulId },
      { name: 'amount', value: amount },
    ],
  },
});

describe('parseExplorerClaims', () => {
  it('reads Claimed logs as soul, amount, time and transaction', () => {
    expect(parseExplorerClaims([log('677', '1773487479149689290', '2026-12-08T07:27:00.000000Z')])).toEqual([
      { soulId: 677n, amount: 1773487479149689290n, at: Date.UTC(2026, 11, 8, 7, 27) / 1000, txHash: `0x${'ab'.repeat(32)}` },
    ]);
  });

  it('skips other events and anything malformed instead of showing a zero', () => {
    const other = { ...log('1', '1', '2026-12-08T00:00:00Z'), decoded: { method_call: 'Withdrawn(address,uint256)', parameters: [] } };
    expect(
      parseExplorerClaims([
        other,
        log('1', 'NaN', '2026-12-08T00:00:00Z'),
        log('1', '5', 'not a date'),
        log('1', '5', '2026-12-08T00:00:00Z', '0x123'),
        { decoded: null },
        null,
      ]),
    ).toEqual([]);
    expect(parseExplorerClaims({ not: 'a list' })).toEqual([]);
  });
});

describe('weeklyClaimTotals', () => {
  const now = 1_800_000_000;
  const WEEK = 7 * 86_400;
  const claim = (at: number, amount: bigint) => ({ soulId: 1n, amount, at, txHash: `0x${'00'.repeat(32)}` as const });

  it('sums claims into weeks ending now, oldest first', () => {
    const weeks = weeklyClaimTotals([claim(now - 10, 5n), claim(now - WEEK - 1, 2n), claim(now - WEEK - 2, 3n)], now, 3);
    expect(weeks.map((w) => [w.total, w.count])).toEqual([[0n, 0], [5n, 2], [5n, 1]]);
    expect(weeks[0]!.start).toBe(now - 3 * WEEK);
  });

  it('puts a claim on a boundary in the later week and leaves out the rest', () => {
    const weeks = weeklyClaimTotals([claim(now - WEEK, 7n), claim(now - 3 * WEEK - 1, 9n), claim(now + 1, 9n)], now, 3);
    expect(weeks.map((w) => w.total)).toEqual([0n, 0n, 7n]);
  });
});

describe('summarizeHolders', () => {
  it('counts the souls that earn, sums every hold and ranks by hold', () => {
    const s = summarizeHolders([
      { soulId: 3n, hold: wbt('9') },
      { soulId: 1n, hold: wbt('200') },
      { soulId: 2n, hold: wbt('200') },
      { soulId: 4n, hold: wbt('5000') },
    ]);
    expect(s.earning).toBe(3);
    expect(s.totalHold).toBe(wbt('5409'));
    expect(s.ranked.map((e) => e.soulId)).toEqual([4n, 1n, 2n, 3n]);
  });
});

describe('formatWbt', () => {
  it('shows whole coins from 1,000, two decimals from 1 and four below', () => {
    expect(formatWbt(wbt('3676158.78'))).toBe('3,676,159');
    expect(formatWbt(wbt('18.612654632259112715'))).toBe('18.61');
    expect(formatWbt(wbt('0.13169733'))).toBe('0.1317');
    expect(formatWbt(wbt('18.612654632259112715'), 4)).toBe('18.6127');
  });

  it('writes a whole number of WBT without decimals', () => {
    expect(formatWbt(wbt('200'))).toBe('200');
    expect(formatWbt(wbt('200.5'))).toBe('200.50');
  });

  it('writes nothing as a plain 0, not 0.0000', () => {
    expect(formatWbt(0n)).toBe('0');
    expect(formatWbt(0n, 4)).toBe('0');
  });
});

describe('parseSoulQuery', () => {
  const OWNER = '0x4aF478e0B14Abd6106766247061DEfccDb9ad859';

  it('reads a wallet address, checksummed and trimmed', () => {
    expect(parseSoulQuery(` ${OWNER.toLowerCase()} `)).toEqual({ kind: 'wallet', address: OWNER });
  });

  it('reads a Soul ID however it is written', () => {
    for (const text of ['1337', '#1337', ' # 1337 ', 'Soul #1337', 'soul 1337', '001337']) {
      expect(parseSoulQuery(text)).toEqual({ kind: 'soul', soulId: 1337n });
    }
    expect(parseSoulQuery('9'.repeat(18))).toEqual({ kind: 'soul', soulId: 10n ** 18n - 1n });
  });

  it('refuses anything else', () => {
    for (const text of ['', '#', '0', '#000', '-5', '1.5', '1,337', '0x1234', '0x539', 'abc', '9'.repeat(19), OWNER.slice(0, -1)]) {
      expect(parseSoulQuery(text)).toBeNull();
    }
  });
});

describe('formatCountdown', () => {
  it('shows the two largest units, and "now" at zero', () => {
    expect(formatCountdown(21 * 86_400 + 10 * 3_600 + 59)).toBe('21d 10h');
    expect(formatCountdown(4 * 3_600 + 5 * 60 + 9)).toBe('4h 05m');
    expect(formatCountdown(187)).toBe('3m 07s');
    expect(formatCountdown(0)).toBe('now');
    expect(formatCountdown(-5)).toBe('now');
  });
});

describe('formatAgo', () => {
  it('rounds down to the largest whole unit', () => {
    expect(formatAgo(1000, 1000 - 59)).toBe('just now');
    expect(formatAgo(10_000, 10_000 - 5 * 60)).toBe('5 min ago');
    expect(formatAgo(100_000, 100_000 - 3 * 3_600 - 1)).toBe('3 h ago');
    expect(formatAgo(1_000_000, 1_000_000 - 2 * 86_400)).toBe('2 d ago');
  });
});

describe('periodProgress', () => {
  const end = 10_000_000;
  const P = 2_592_000;

  it('is day 1 at the start of a period and day 30 in its last day', () => {
    expect(periodProgress(end, end - P)).toEqual({ elapsed: 0, day: 1, left: P });
    expect(periodProgress(end, end - 3_600)).toMatchObject({ day: 30, left: 3_600 });
  });

  it('counts the elapsed share and the time left in the middle', () => {
    // The user's soul on 8 Dec: 27.04 days into the period, 2.96 days to go.
    const p = periodProgress(end, end - 256_032);
    expect(p.day).toBe(28);
    expect(p.left).toBe(256_032);
    expect(p.elapsed).toBeCloseTo((P - 256_032) / P, 6);
  });

  it('stays within the period at either edge', () => {
    expect(periodProgress(end, end + 50)).toEqual({ elapsed: 1, day: 30, left: 0 });
    expect(periodProgress(end, end - P - 50)).toEqual({ elapsed: 0, day: 1, left: P + 50 });
  });
});
