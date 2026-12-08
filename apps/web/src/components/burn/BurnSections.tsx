'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { burnValueUsd, compactWbt, etherscanTx, formatBurnWbt, formatUsd, monthlyBurns, type Burn } from '@/lib/burn';
import { utcDate } from '@/lib/shareCard';
import s from './burn.module.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Sep 22": fixed names, since en-GB date formatting writes September as "Sept" on some systems. */
export const monthLabel = (sec: number) => {
  const d = new Date(sec * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const yearOf = (sec: number) => new Date(sec * 1000).getUTCFullYear();

/** The fewest months the zoom shows, so a bar never fills the whole chart. */
export const MIN_MONTHS = 3;

type Drag = { kind: 'from' | 'to' | 'pan'; x0: number; from: number; to: number };

/**
 * Burns per calendar month, every month since the first burn. Below the bars a navigator shows
 * all of them: drag its handles (or use the arrow keys on them) to zoom into any stretch, drag
 * the window to pan, or pick a year. The bars rescale to the tallest month in view. Hovering or
 * tapping a bar shows what it holds; the latest month with a burn is shown until then.
 */
export function BurnChart({ burns, now, priceAt = null }: { burns: Burn[]; now: number; priceAt?: ((at: number) => number | null) | null }) {
  const buckets = monthlyBurns(burns, now);
  const n = buckets.length;
  const [range, setRange] = useState<[number, number] | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  if (n === 0) return <p className={s.hint}>No burns yet.</p>;

  const gap = Math.min(MIN_MONTHS, n) - 1;
  const [from, to] = range ?? [0, n - 1];
  const zoom = (f: number, t: number) => {
    setActive(null);
    setRange(f === 0 && t === n - 1 ? null : [f, t]);
  };

  const usd = priceAt ? buckets.map((b) => burns.filter((x) => x.at >= b.start && x.at < b.end).reduce((sum, x) => sum + burnValueUsd(x.amount, priceAt(x.at) ?? 0), 0)) : null;
  const visible = buckets.slice(from, to + 1);
  const max = visible.reduce((m, b) => (b.total > m ? b.total : m), 0n);
  const allMax = buckets.reduce((m, b) => (b.total > m ? b.total : m), 0n);
  const latest = visible.reduce((found, b, i) => (b.count > 0 ? i : found), visible.length - 1);
  const current = active ?? latest;
  const shown = visible[current];
  const pct = (v: bigint, top: bigint) => (top === 0n ? 0 : Number((v * 1000n) / top) / 10);

  const years = [...new Set(buckets.map((b) => yearOf(b.start)))];
  const yearRange = (y: number): [number, number] => {
    const first = buckets.findIndex((b) => yearOf(b.start) === y);
    let last = first;
    buckets.forEach((b, i) => {
      if (yearOf(b.start) === y) last = i;
    });
    return [Math.min(first, n - 1 - gap), Math.max(last, Math.min(first, n - 1 - gap) + gap)];
  };

  const slotAt = (clientX: number) => {
    const r = navRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return null;
    return { slot: ((clientX - r.left) / r.width) * n, width: r.width };
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    const kind = (e.target as HTMLElement).closest<HTMLElement>('[data-drag]')?.dataset.drag as Drag['kind'] | undefined;
    let f = from;
    let t = to;
    if (!kind) {
      // A press outside the window centres the window there, then drags it.
      const at = slotAt(e.clientX);
      if (!at) return;
      const span = t - f;
      f = clamp(Math.floor(at.slot) - Math.floor(span / 2), 0, n - 1 - span);
      t = f + span;
      zoom(f, t);
    }
    drag.current = { kind: kind ?? 'pan', x0: e.clientX, from: f, to: t };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const at = d ? slotAt(e.clientX) : null;
    if (!d || !at) return;
    if (d.kind === 'from') zoom(clamp(Math.round(at.slot), 0, d.to - gap), d.to);
    else if (d.kind === 'to') zoom(d.from, clamp(Math.round(at.slot) - 1, d.from + gap, n - 1));
    else {
      const span = d.to - d.from;
      const f = clamp(d.from + Math.round(((e.clientX - d.x0) / at.width) * n), 0, n - 1 - span);
      zoom(f, f + span);
    }
  };
  const onUp = () => {
    drag.current = null;
  };
  const onKey = (end: 'from' | 'to') => (e: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 };
    const lo = end === 'from' ? 0 : from + gap;
    const hi = end === 'from' ? to - gap : n - 1;
    const cur = end === 'from' ? from : to;
    let next: number | null = null;
    if (e.key in steps) next = clamp(cur + steps[e.key]!, lo, hi);
    else if (e.key === 'Home') next = lo;
    else if (e.key === 'End') next = hi;
    if (next === null) return;
    e.preventDefault();
    if (end === 'from') zoom(next, to);
    else zoom(from, next);
  };

  return (
    <div>
      <div className={s.chartBar}>
        <div className={s.presets} role="group" aria-label="Show a year">
          <button
            type="button"
            className={range === null ? s.presetActive : s.preset}
            aria-pressed={range === null}
            onClick={() => zoom(0, n - 1)}
            data-testid="burn-year-all"
          >
            All
          </button>
          {years.map((y) => {
            const [f, t] = yearRange(y);
            const on = range !== null && range[0] === f && range[1] === t;
            return (
              <button key={y} type="button" className={on ? s.presetActive : s.preset} aria-pressed={on} onClick={() => zoom(f, t)} data-testid={`burn-year-${y}`}>
                {y}
              </button>
            );
          })}
        </div>
        {shown ? (
          <p className={s.detail} data-testid="burn-detail">
            <span>{monthLabel(shown.start)}</span>
            <strong>{formatBurnWbt(shown.total)} WBT</strong>
            {usd ? <span>{formatUsd(usd[from + current]!)}</span> : null}
            <span>{shown.count === 1 ? '1 burn' : `${shown.count} burns`}</span>
          </p>
        ) : null}
      </div>

      <div className={s.bars} data-testid="burn-bars" onMouseLeave={() => setActive(null)}>
        {visible.map((b, i) => (
          <button
            key={b.start}
            type="button"
            className={`${s.bar} ${i === current ? s.barActive : ''}`}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            aria-label={`${monthLabel(b.start)}: ${formatBurnWbt(b.total)} WBT`}
            data-testid="burn-bar"
          >
            <span className={s.barFill} style={{ height: `${Math.max(pct(b.total, max), b.count > 0 ? 1.5 : 0)}%` }} />
          </button>
        ))}
      </div>
      <div className={s.barAxis}>
        <span>{monthLabel(visible[0]!.start)}</span>
        <span data-testid="burn-tallest">Tallest bar in view: {compactWbt(max)} WBT</span>
        <span>{monthLabel(visible.at(-1)!.start)}</span>
      </div>

      <div className={s.navHead}>
        <span className="mono-upper">Zoom</span>
        <span data-testid="burn-range-label">
          {monthLabel(buckets[from]!.start)} – {monthLabel(buckets[to]!.start)} · {to - from + 1} months
        </span>
      </div>
      <div
        ref={navRef}
        className={s.nav}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        data-testid="burn-nav"
      >
        <div className={s.navBars} aria-hidden>
          {buckets.map((b, i) => (
            <span key={b.start} className={i >= from && i <= to ? s.navIn : s.navOut} style={{ height: `${Math.max(pct(b.total, allMax), b.count > 0 ? 4 : 0)}%` }} />
          ))}
        </div>
        <div className={s.navWindow} style={{ left: `${(from / n) * 100}%`, width: `${((to - from + 1) / n) * 100}%` }} data-drag="pan" data-testid="burn-nav-window" />
        {(['from', 'to'] as const).map((end) => {
          const v = end === 'from' ? from : to;
          return (
            <div
              key={end}
              role="slider"
              tabIndex={0}
              className={s.navHandle}
              style={{ left: `${((end === 'from' ? from : to + 1) / n) * 100}%` }}
              data-drag={end}
              aria-label={end === 'from' ? 'First month shown' : 'Last month shown'}
              aria-valuemin={end === 'from' ? 0 : from + gap}
              aria-valuemax={end === 'from' ? to - gap : n - 1}
              aria-valuenow={v}
              aria-valuetext={monthLabel(buckets[v]!.start)}
              onKeyDown={onKey(end)}
              data-testid={`burn-range-${end}`}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * Every burn, newest first, each linked to its Ethereum transaction, with what it was worth on the
 * day when there are prices.
 */
export function BurnTable({ burns, priceAt = null }: { burns: Burn[]; priceAt?: ((at: number) => number | null) | null }) {
  const [all, setAll] = useState(false);
  const rows = all ? burns : burns.slice(0, 15);
  return (
    <>
      <div className={s.tableWrap}>
        <table className="data-table" data-testid="burn-table">
          <thead>
            <tr>
              <th>Date (UTC)</th>
              <th className={s.num}>Burned</th>
              {priceAt ? <th className={s.num}>Value then</th> : null}
              <th className={s.num}>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.txHash}>
                <td>{utcDate(b.at)}</td>
                <td className={s.num}>{formatBurnWbt(b.amount)} WBT</td>
                {priceAt ? <td className={s.num}>{formatUsd(burnValueUsd(b.amount, priceAt(b.at) ?? 0))}</td> : null}
                <td className={s.num}>
                  <a href={etherscanTx(b.txHash)} target="_blank" rel="noopener noreferrer" className={s.txLink}>
                    {b.txHash.slice(0, 8)}…{b.txHash.slice(-4)} ↗
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {burns.length > 15 ? (
        <button type="button" className={s.linkButton} onClick={() => setAll((v) => !v)} data-testid="burn-table-toggle">
          {all ? 'Show the latest 15' : `Show all ${burns.length}`}
        </button>
      ) : null}
    </>
  );
}
