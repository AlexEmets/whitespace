'use client';

import { useId, useState } from 'react';
import { PACE_WEEKS, compactWbt, forecastBurns } from '@/lib/burn';
import { utcDate } from '@/lib/shareCard';
import s from './burn.module.css';

const WEEK = 7 * 86_400;
const MAX_WEEKS = 260;
export const HISTORY_WEEKS = 52;
const UNIT = 1e8;

export type Pace = { perWeek: bigint; low: bigint; high: bigint };

/** Weeks from `now` to the end of a UTC year, at least one. */
export function weeksToYearEnd(now: number, year: number): number {
  return Math.max(1, Math.floor((Date.UTC(year, 11, 31, 23, 59) / 1000 - now) / WEEK));
}

/**
 * The history line and the projection cone in a `width`×`height` box, over a window that starts
 * at `from`. The y axis runs from the total at `from` to the fast-pace total, so the year ahead
 * is as legible as the year behind even though the all-time total dwarfs both. Display-only
 * floats; the figures printed beside the chart are exact.
 */
export function projectionGeometry(
  history: Array<{ at: number; total: bigint }>,
  from: number,
  now: number,
  target: number,
  totals: { now: bigint; then: bigint; low: bigint; high: bigint },
  width: number,
  height: number,
) {
  const t1 = Math.max(target, now + 1);
  const base = history.filter((p) => p.at <= from).at(-1)?.total ?? 0n;
  const lo = Number(base) / UNIT;
  const span = Number(totals.high) / UNIT - lo || 1;
  const x = (t: number) => ((t - from) / (t1 - from)) * width;
  const y = (v: bigint) => height - ((Number(v) / UNIT - lo) / span) * height;
  const r = (n: number) => Math.round(n * 10) / 10;
  let line = `M0 ${r(y(base))}`;
  for (const p of history) if (p.at > from) line += ` H${r(x(p.at))} V${r(y(p.total))}`;
  line += ` H${r(x(now))}`;
  const nx = r(x(now));
  const ny = r(y(totals.now));
  return {
    line,
    projection: `M${nx} ${ny} L${r(x(t1))} ${r(y(totals.then))}`,
    cone: `M${nx} ${ny} L${r(x(t1))} ${r(y(totals.high))} L${r(x(t1))} ${r(y(totals.low))} Z`,
    nowX: nx,
    base,
  };
}

const W = 1000;
const H = 240;

/**
 * Where the burn pace leads: pick a date (slider or a preset) and see how much more WBT the
 * current pace would burn by then, with the range of the slowest and fastest recent month.
 */
export function BurnForecast({
  history,
  total,
  pace,
  now,
}: {
  history: Array<{ at: number; total: bigint }>;
  total: bigint;
  pace: Pace;
  now: number;
}) {
  const year = new Date(now * 1000).getUTCFullYear();
  const presets = [
    { label: `End of ${year + 1}`, weeks: weeksToYearEnd(now, year + 1) },
    { label: 'In 1 year', weeks: 52 },
    { label: 'In 3 years', weeks: 156 },
    { label: 'In 5 years', weeks: MAX_WEEKS },
  ];
  const [weeks, setWeeks] = useState(presets[0]!.weeks);
  const target = now + weeks * WEEK;
  const f = forecastBurns(total, pace, now, target);
  // The last year of history: far enough back to show the pace, near enough that the one-off
  // burns of earlier years do not flatten everything after them.
  const from = now - HISTORY_WEEKS * WEEK;
  const g = projectionGeometry(history, from, now, target, { now: total, then: f.totalThen, low: total + f.moreLow, high: total + f.moreHigh }, W, H);
  const fill = `${useId().replace(/:/g, '')}-cone`;

  return (
    <div className={s.forecast} data-testid="burn-forecast">
      <div className={s.forecastHead}>
        <div>
          <div className="mono-upper">By {utcDate(target)}, at the current pace</div>
          <div className={s.forecastBig} data-testid="forecast-more">+{compactWbt(f.more)} WBT</div>
          <p className={s.forecastNote} data-testid="forecast-range">
            {compactWbt(f.moreLow)} to {compactWbt(f.moreHigh)} at the slowest and fastest four weeks of the last {PACE_WEEKS}.
            That makes <strong data-testid="forecast-total">{compactWbt(f.totalThen)} WBT</strong> burned in all.
          </p>
        </div>
        <div className={s.presets}>
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              className={weeks === p.weeks ? s.presetActive : s.preset}
              onClick={() => setWeeks(p.weeks)}
              data-testid={`forecast-preset-${p.weeks}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <input
        type="range"
        min={1}
        max={MAX_WEEKS}
        value={weeks}
        onChange={(e) => setWeeks(Number(e.target.value))}
        className={s.slider}
        aria-label="Weeks ahead"
        data-testid="forecast-slider"
      />

      <figure className={s.projection}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`WBT burned over time, and the projection to ${utcDate(target)}`}>
          <defs>
            <linearGradient id={fill} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" style={{ stopColor: 'rgb(var(--accent-rgb))', stopOpacity: 0.05 }} />
              <stop offset="1" style={{ stopColor: 'rgb(var(--accent-rgb))', stopOpacity: 0.22 }} />
            </linearGradient>
          </defs>
          <path d={g.cone} fill={`url(#${fill})`} />
          <line x1={g.nowX} x2={g.nowX} y1={0} y2={H} vectorEffect="non-scaling-stroke" style={{ stroke: 'var(--border-strong)', strokeDasharray: '3 4' }} />
          <path d={g.line} vectorEffect="non-scaling-stroke" style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 1.8, strokeLinejoin: 'round' }} />
          <path d={g.projection} vectorEffect="non-scaling-stroke" style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 1.8, strokeDasharray: '6 5' }} />
        </svg>
        <figcaption className={s.axis}>
          <span>{utcDate(from)}</span>
          <span className={s.today} style={{ left: `${(g.nowX / W) * 100}%` }}>
            today
          </span>
          <span>{utcDate(target)}</span>
        </figcaption>
        <p className={s.yRange} data-testid="forecast-axis">
          {compactWbt(g.base)} → {compactWbt(total + f.moreHigh)} WBT burned in all
        </p>
      </figure>
      <p className={s.caveat}>
        A projection, not a promise: WhiteBIT burns by hand, every few days and in amounts it decides. The pace is the
        average weekly burn of the last {PACE_WEEKS} weeks, {compactWbt(pace.perWeek)} WBT.
      </p>
    </div>
  );
}
