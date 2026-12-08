'use client';

import { useState } from 'react';
import { formatCompactMoney } from '@/lib/money';
import { explorerTxUrl, formatAgo, formatPeriodRate, formatWbt, formatYearlyRate } from '@/lib/souls';
import type { SoulsSnapshot } from '@/lib/soulsData';
import { Dash, Tile, TileRow, TileUnit } from '../portfolio/AccountPage';
import s from './souls.module.css';

const big = (wei: string) => BigInt(wei);
const compact = (wei: string) => formatCompactMoney(big(wei), 18);

/** The five headline numbers. A section the server could not build shows a dash with why. */
export function SoulStats({ snapshot, reason }: { snapshot: SoulsSnapshot | null; reason: string }) {
  const t = snapshot?.totals;
  const dash = <Dash reason={reason} />;
  return (
    <TileRow>
      <Tile label="WB Souls" testId="souls-total" value={t ? Number(t.souls).toLocaleString('en-US') : dash} note="created on Whitechain" />
      <Tile label="Earning" testId="souls-earning" value={t ? t.earning.toLocaleString('en-US') : dash} note="souls holding 10+ WBT" />
      <Tile label="On hold" testId="souls-hold" value={t ? <>{compact(t.totalHold)}<TileUnit>WBT</TileUnit></> : dash} note="across all souls" />
      <Tile label="SoulDrop pool" testId="souls-pool" lead value={t ? <>{compact(t.pool)}<TileUnit>WBT</TileUnit></> : dash} note="filled by Whitechain fees" />
      <Tile
        label="Claimed in 30 days"
        testId="souls-claimed30"
        value={snapshot?.claimed30d ? <>{compact(snapshot.claimed30d)}<TileUnit>WBT</TileUnit></> : dash}
      />
    </TileRow>
  );
}

/** Every level: the hold it needs and what it pays now. The looked-up soul's level is marked. */
export function LevelTable({ rates, current }: { rates: SoulsSnapshot['rates']; current: number | null }) {
  if (!rates) return <Dash reason="the rates could not be read" />;
  return (
    <div className={s.tableWrap}>
      <table className="data-table" data-testid="souls-levels">
        <thead>
          <tr>
            <th>Level</th>
            <th>Hold</th>
            <th className={s.num}>Rate / 30 days</th>
            <th className={`${s.num} ${s.hideNarrow}`}>≈ a year</th>
          </tr>
        </thead>
        <tbody>
          {rates.slice(1).map((r) => (
            <tr key={r.level} className={r.level === current ? s.currentRow : undefined} data-current={r.level === current || undefined}>
              <td>
                {r.level}
                {r.level === current ? <span className={s.youTag}>you</span> : null}
              </td>
              <td>
                {formatWbt(big(r.min), 0)}
                {r.max ? ` – ${formatWbt(big(r.max), 0)}` : '+'} WBT
              </td>
              <td className={s.num}>{formatPeriodRate(big(r.percent))}</td>
              <td className={`${s.num} ${s.hideNarrow}`}>{formatYearlyRate(big(r.percent))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const shortDate = (sec: number) =>
  new Date(sec * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });

/** WBT claimed per week, as bars. Weeks the explorer has no history for are not drawn. */
export function ClaimsChart({ weekly, full }: { weekly: SoulsSnapshot['weekly']; full: number }) {
  if (!weekly) return <Dash reason="the claim history could not be read" />;
  if (weekly.length === 0) return <p className={s.hint}>No claims recorded yet.</p>;
  const max = weekly.reduce((m, w) => (big(w.total) > m ? big(w.total) : m), 0n);
  return (
    <>
      <div className={s.chart} data-testid="souls-chart">
        {weekly.map((w) => {
          const h = max === 0n ? 0 : Number((big(w.total) * 1000n) / max) / 10;
          return (
            <div key={w.start} className={s.bar} title={`${w.count} claims`}>
              <span className={s.barValue}>{compact(w.total)}</span>
              <div className={s.barTrack}>
                <div className={s.barFill} style={{ height: `${Math.max(h, w.count > 0 ? 2 : 0)}%` }} />
              </div>
              <span className={s.barLabel}>{shortDate(w.start)}</span>
            </div>
          );
        })}
      </div>
      {weekly.length < full ? (
        <p className={s.chartNote}>The explorer’s claim history starts when Whitechain moved to L2, so earlier weeks are not shown.</p>
      ) : null}
    </>
  );
}

/** The biggest holders, ten at a time, with what each has waiting to claim. */
export function SoulLeaderboard({ rows }: { rows: SoulsSnapshot['leaderboard'] }) {
  const [all, setAll] = useState(false);
  if (!rows) return <Dash reason="the holders could not be read" />;
  const shown = all ? rows : rows.slice(0, 10);
  return (
    <>
      <div className={s.tableWrap}>
        <table className="data-table" data-testid="souls-leaderboard">
          <thead>
            <tr>
              <th>#</th>
              <th>Soul</th>
              <th className={s.num}>On hold</th>
              <th className={`${s.num} ${s.hideNarrow}`}>Level</th>
              <th className={s.num}>Unclaimed</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.soulId}>
                <td>{r.rank}</td>
                <td>#{r.soulId}</td>
                <td className={s.num}>{formatWbt(big(r.hold), 0)}</td>
                <td className={`${s.num} ${s.hideNarrow}`}>{r.level}</td>
                <td className={s.num}>{r.unclaimed === null ? '—' : formatWbt(big(r.unclaimed))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 10 ? (
        <button type="button" className={s.linkButton} onClick={() => setAll((v) => !v)} data-testid="souls-leaderboard-toggle">
          {all ? 'Show top 10' : `Show top ${rows.length}`}
        </button>
      ) : null}
    </>
  );
}

/** The newest claims, each linked to its transaction. */
export function RecentClaims({ claims, now }: { claims: SoulsSnapshot['recentClaims']; now: number }) {
  if (!claims) return <Dash reason="the claim history could not be read" />;
  if (claims.length === 0) return <p className={s.hint}>No claims yet.</p>;
  return (
    <ul className={s.feed} data-testid="souls-recent">
      {claims.map((c) => (
        <li key={c.txHash}>
          <span className={s.feedSoul}>Soul #{c.soulId}</span>
          <span className="pos">+{formatWbt(big(c.amount))} WBT</span>
          <a href={explorerTxUrl(c.txHash)} target="_blank" rel="noopener noreferrer" className={s.feedTime}>
            {formatAgo(now, c.at)} ↗
          </a>
        </li>
      ))}
    </ul>
  );
}
