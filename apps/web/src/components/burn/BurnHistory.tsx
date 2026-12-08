'use client';

import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatBurnWbt, formatUsd, type HistoryPoint } from '@/lib/burn';
import { utcDate } from '@/lib/shareCard';
import s from './burn.module.css';

const W = 1000;
const H = 260;
const UNIT = 1e8;
const DAY = 86_400;

/** Round gridline values from zero to the first at or above `max`. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((st) => st >= raw - 1e-9)!;
  const out: number[] = [0];
  while (out.at(-1)! < max - 1e-9) out.push(Number((out.length * step).toPrecision(12)));
  return out;
}

const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));

/** Axis labels: 80M, 2.5M, 400K; $1.5B, $250M. */
export function tickLabel(v: number, usd: boolean): string {
  const p = usd ? '$' : '';
  if (v >= 1e9) return `${p}${trim(v / 1e9, 2)}B`;
  if (v >= 1e6) return `${p}${trim(v / 1e6, 1)}M`;
  if (v >= 1e3) return `${p}${trim(v / 1e3, 1)}K`;
  return `${p}${trim(v, 0)}`;
}

/** A polyline through `values`, evenly spaced across `width`, zero at the bottom and `top` at the top. */
export function linePath(values: number[], top: number, width: number, height: number): string {
  const step = width / Math.max(1, values.length - 1);
  const r = (n: number) => Math.round(n * 10) / 10;
  return values.map((v, i) => `${i === 0 ? 'M' : 'L'}${r(i * step)} ${r(height - (v / top) * height)}`).join(' ');
}

/**
 * Everything burned to date, any day since the first burn: in WBT, or in dollars as what the
 * burned WBT was worth when it was burned and what all of it was worth on the day. Hover, tap or
 * use the arrow keys to read a day.
 */
export function BurnHistory({ points }: { points: HistoryPoint[] }) {
  const hasUsd = points.length > 0 && points.every((p) => p.spent !== null && p.worth !== null);
  const [mode, setMode] = useState<'wbt' | 'usd'>('wbt');
  const [active, setActive] = useState<number | null>(null);
  const fill = `${useId().replace(/:/g, '')}-area`;
  const usd = mode === 'usd' && hasUsd;
  const n = points.length;
  if (n === 0) return null;

  const main = points.map((p) => (usd ? p.spent! : Number(p.wbt) / UNIT));
  const worth = usd ? points.map((p) => p.worth!) : [];
  const ticks = niceTicks(Math.max(...main, ...worth));
  const top = ticks.at(-1)!;
  const line = linePath(main, top, W, H);
  const i = active ?? n - 1;
  const p = points[i]!;
  const x = (i / Math.max(1, n - 1)) * W;
  const yOf = (v: number) => H - (v / top) * H;

  const first = points[0]!.day;
  const last = points[n - 1]!.day;
  const years: number[] = [];
  for (let y = new Date(first * 1000).getUTCFullYear() + 1; Date.UTC(y, 0, 1) / 1000 <= last; y++) years.push(y);

  const readout = [
    utcDate(p.day),
    `${formatBurnWbt(p.wbt)} WBT burned`,
    ...(p.spent !== null ? [`${formatUsd(p.spent)} when burned`] : []),
    ...(p.worth !== null ? [`worth ${formatUsd(p.worth)} that day`] : []),
  ].join(', ');

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0) return;
    setActive(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (n - 1)));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, PageDown: -30, PageUp: 30 };
    let next: number | null = null;
    if (e.key in moves) next = Math.min(n - 1, Math.max(0, i + moves[e.key]!));
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
  };

  return (
    <div data-testid="burn-history">
      <div className={s.chartBar}>
        <div className={s.toggle} role="group" aria-label="Show burns in">
          <button type="button" className={!usd ? s.toggleActive : undefined} aria-pressed={!usd} onClick={() => setMode('wbt')} data-testid="history-mode-wbt">
            WBT
          </button>
          <button
            type="button"
            className={usd ? s.toggleActive : undefined}
            aria-pressed={usd}
            disabled={!hasUsd}
            title={hasUsd ? undefined : 'WBT prices are not available right now'}
            onClick={() => setMode('usd')}
            data-testid="history-mode-usd"
          >
            USD
          </button>
        </div>
        <dl className={s.readout} data-testid="history-readout" aria-live="polite">
          <div>
            <dt>Date</dt>
            <dd>{utcDate(p.day)}</dd>
          </div>
          <div>
            <dt>Burned to date</dt>
            <dd data-testid="history-wbt">{formatBurnWbt(p.wbt)} WBT</dd>
          </div>
          {p.spent !== null ? (
            <div>
              <dt>
                {usd ? <i className={s.keySolid} aria-hidden /> : null} Value when burned
              </dt>
              <dd data-testid="history-spent">{formatUsd(p.spent)}</dd>
            </div>
          ) : null}
          {p.worth !== null ? (
            <div>
              <dt>
                {usd ? <i className={s.keyDashed} aria-hidden /> : null} Worth that day
              </dt>
              <dd data-testid="history-worth">{formatUsd(p.worth)}</dd>
            </div>
          ) : null}
        </dl>
      </div>

      <div className={s.historyFrame}>
        <div className={s.yTicks} aria-hidden>
          {ticks.map((t) => (
            <span key={t} style={{ top: `${(1 - t / top) * 100}%` }}>
              {tickLabel(t, usd)}
            </span>
          ))}
        </div>
        <div
          className={s.historyPlot}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKey}
          tabIndex={0}
          role="slider"
          aria-label="Day to read; arrow keys move a week, Page Up and Page Down a month"
          aria-valuemin={0}
          aria-valuemax={n - 1}
          aria-valuenow={i}
          aria-valuetext={readout}
          data-testid="history-plot"
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: 'rgb(var(--accent-rgb))', stopOpacity: 0.22 }} />
                <stop offset="1" style={{ stopColor: 'rgb(var(--accent-rgb))', stopOpacity: 0 }} />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <line key={t} x1={0} x2={W} y1={yOf(t)} y2={yOf(t)} vectorEffect="non-scaling-stroke" className={s.grid} />
            ))}
            <path d={`${line} L${W} ${H} L0 ${H} Z`} fill={`url(#${fill})`} />
            {usd ? <path d={linePath(worth, top, W, H)} vectorEffect="non-scaling-stroke" className={s.worthLine} data-testid="history-worth-line" /> : null}
            <path d={line} vectorEffect="non-scaling-stroke" className={s.mainLine} data-testid="history-line" />
            <line x1={x} x2={x} y1={0} y2={H} vectorEffect="non-scaling-stroke" className={s.crosshair} />
          </svg>
          <span className={s.dot} style={{ left: `${(x / W) * 100}%`, top: `${(yOf(main[i]!) / H) * 100}%` }} />
          {usd ? <span className={s.dotMuted} style={{ left: `${(x / W) * 100}%`, top: `${(yOf(worth[i]!) / H) * 100}%` }} /> : null}
        </div>
      </div>
      <div className={s.yearAxis} aria-hidden>
        {years.map((y) => (
          <span key={y} style={{ left: `${((Date.UTC(y, 0, 1) / 1000 - first) / Math.max(DAY, last - first)) * 100}%` }}>
            {y}
          </span>
        ))}
      </div>
      <p className={s.axisNote}>
        {usd
          ? 'Value when burned adds up each burn at the WBT price of its day; worth that day is everything burned so far at that day’s price.'
          : 'WBT burned to date, a point a day since the first burn.'}
      </p>
    </div>
  );
}
