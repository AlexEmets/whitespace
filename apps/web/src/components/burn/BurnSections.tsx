'use client';

import { useState } from 'react';
import { burnValueUsd, compactWbt, etherscanTx, formatBurnWbt, formatUsd, monthlyBurns, weeklyBurns, type Burn, type BurnBucket } from '@/lib/burn';
import { utcDate } from '@/lib/shareCard';
import s from './burn.module.css';

const shortDate = (sec: number) => new Date(sec * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const monthLabel = (sec: number) => new Date(sec * 1000).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

export const CHART_WEEKS = 26;

/**
 * Burns per week (last half year) or per month (all of them). Hovering or tapping a bar shows
 * what it holds; the latest bar is shown until then.
 */
export function BurnChart({ burns, now }: { burns: Burn[]; now: number }) {
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [active, setActive] = useState<number | null>(null);
  const buckets: BurnBucket[] = mode === 'week' ? weeklyBurns(burns, now, CHART_WEEKS) : monthlyBurns(burns, now);
  const max = buckets.reduce((m, b) => (b.total > m ? b.total : m), 0n);
  // Until a bar is picked, show the latest one that has a burn in it.
  const latest = buckets.reduce((found, b, i) => (b.count > 0 ? i : found), buckets.length - 1);
  const current = active ?? latest;
  const shown = buckets[current];
  const label = (b: BurnBucket) => (mode === 'week' ? `${shortDate(b.start)} – ${shortDate(b.end - 1)}` : monthLabel(b.start));

  return (
    <div>
      <div className={s.chartBar}>
        <div className={s.toggle} role="group" aria-label="Group burns by">
          {(['week', 'month'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={mode === m ? s.toggleActive : undefined}
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                setActive(null);
              }}
              data-testid={`burn-mode-${m}`}
            >
              {m === 'week' ? 'Weekly' : 'Monthly'}
            </button>
          ))}
        </div>
        {shown ? (
          <p className={s.detail} data-testid="burn-detail">
            <span>{label(shown)}</span>
            <strong>{formatBurnWbt(shown.total)} WBT</strong>
            <span>{shown.count === 1 ? '1 burn' : `${shown.count} burns`}</span>
          </p>
        ) : null}
      </div>
      <div className={s.bars} data-testid="burn-bars" onMouseLeave={() => setActive(null)}>
        {buckets.map((b, i) => {
          const h = max === 0n ? 0 : Number((b.total * 1000n) / max) / 10;
          return (
            <button
              key={b.start}
              type="button"
              className={`${s.bar} ${i === current ? s.barActive : ''}`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
              aria-label={`${label(b)}: ${formatBurnWbt(b.total)} WBT`}
              data-testid="burn-bar"
            >
              <span className={s.barFill} style={{ height: `${Math.max(h, b.count > 0 ? 1.5 : 0)}%` }} />
            </button>
          );
        })}
      </div>
      <div className={s.barAxis}>
        <span>{buckets[0] ? (mode === 'week' ? shortDate(buckets[0].start) : monthLabel(buckets[0].start)) : ''}</span>
        <span>{buckets.at(-1) ? (mode === 'week' ? shortDate(buckets.at(-1)!.start) : monthLabel(buckets.at(-1)!.start)) : ''}</span>
      </div>
      <p className={s.axisNote}>Tallest bar: {compactWbt(max)} WBT.</p>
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
