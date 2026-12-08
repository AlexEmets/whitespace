'use client';

import { useEffect, useState } from 'react';
import { parseEther } from 'viem';
import { LEVEL_FLOORS, MAX_LEVEL, formatPeriodRate, formatWbt, levelFromAmount, periodReward } from '@/lib/souls';
import s from './souls.module.css';

/** The slider runs on a log scale from 10 WBT to 10,000,000 WBT: every level gets room. */
const SLIDER_STEPS = 1000;
const LOG_MIN = 1;
const LOG_MAX = 7;
export const sliderToWbt = (pos: number) => Math.round(10 ** (LOG_MIN + (pos / SLIDER_STEPS) * (LOG_MAX - LOG_MIN)));
export const wbtToSlider = (wbt: number) =>
  Math.round(((Math.log10(Math.min(Math.max(wbt, 10), 10 ** LOG_MAX)) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * SLIDER_STEPS);

/**
 * "What would I earn?" — pick a hold, see its level, the current rate and the reward a period
 * and a year, and how far the next level is. Rates are the live ones from the snapshot.
 */
export function SoulCalculator({ rates, start }: { rates: bigint[] | null; start: bigint | null }) {
  const [wbt, setWbt] = useState(1000);
  const [text, setText] = useState('1000');

  // A looked-up soul's hold becomes the starting point, once.
  const startWbt = start !== null ? Number(start / 10n ** 18n) : null;
  useEffect(() => {
    if (startWbt === null || startWbt < 10) return;
    setWbt(startWbt);
    setText(String(startWbt));
  }, [startWbt]);

  const set = (value: number) => {
    setWbt(value);
    setText(String(value));
  };

  const amount = parseEther(String(Number.isFinite(wbt) && wbt > 0 ? wbt : 0));
  const level = levelFromAmount(amount);
  const rate = rates?.[level];
  const month = rate !== undefined ? periodReward(amount, rate) : null;
  const year = month !== null ? (month * 365n) / 30n : null;
  const next = level < MAX_LEVEL ? LEVEL_FLOORS[level + 1]! : null;

  return (
    <div className={s.calc} data-testid="soul-calculator">
      <div className="mono-upper">Reward calculator</div>
      <label className={s.calcAmount}>
        <input
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value.replace(/,/g, ''));
            if (Number.isFinite(n) && n >= 0) setWbt(Math.min(n, 400_000_000));
          }}
          aria-label="WBT on hold"
          data-testid="calc-amount"
        />
        <span>WBT on hold</span>
      </label>
      <input
        type="range"
        min={0}
        max={SLIDER_STEPS}
        value={wbtToSlider(wbt)}
        onChange={(e) => set(sliderToWbt(Number(e.target.value)))}
        className={s.slider}
        aria-label="WBT on hold, from 10 to 10 million"
        data-testid="calc-slider"
      />
      <dl className={s.calcOut}>
        <div>
          <dt>Level</dt>
          <dd data-testid="calc-level">{level}</dd>
        </div>
        <div>
          <dt>Rate / 30 days</dt>
          <dd>{rate !== undefined ? formatPeriodRate(rate) : '—'}</dd>
        </div>
        <div>
          <dt>Every 30 days</dt>
          <dd className="pos" data-testid="calc-month">{month !== null ? `${formatWbt(month)} WBT` : '—'}</dd>
        </div>
        <div>
          <dt>Over a year</dt>
          <dd data-testid="calc-year">{year !== null ? `≈ ${formatWbt(year)} WBT` : '—'}</dd>
        </div>
      </dl>
      <p className={s.calcNote}>
        {level === 0
          ? 'Under 10 WBT nothing is paid. Hold 10 WBT or more to start earning.'
          : next !== null
            ? `${formatWbt(next - amount, next - amount >= 10n ** 18n ? 0 : 4)} WBT more reaches level ${level + 1}.`
            : 'This is the top level.'}{' '}
        Rates can change; the contract announces each change in advance.
      </p>
    </div>
  );
}
