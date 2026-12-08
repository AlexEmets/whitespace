'use client';

import { useBurnSnapshot } from '@/hooks/useBurnSnapshot';
import { burnPace, burnTotals, compactWbt, cumulativeBurns, etherscanAddress, etherscanTx, formatBurnWbt, WBT_ETH_TOKEN, type Burn } from '@/lib/burn';
import { utcDate } from '@/lib/shareCard';
import { Dash, PageHead, Section, Tile, TileRow, TileUnit } from '../portfolio/AccountPage';
import styles from '../portfolio/accountPage.module.css';
import { WbtTabs } from '../wbt/WbtTabs';
import { BurnForecast } from './BurnForecast';
import { BurnChart, BurnTable } from './BurnSections';
import s from './burn.module.css';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * /burn — every WBT burn, from Ethereum: totals, the pace, a forecast to any date, the weekly and
 * monthly history and every burn transaction. Unofficial, and says so.
 */
export function BurnPage() {
  const { snapshot, error } = useBurnSnapshot();
  const reason = error ? 'the burn history could not be loaded' : 'loading the burn history';
  const burns: Burn[] = snapshot ? snapshot.burns.map((b) => ({ at: b.at, amount: BigInt(b.amount), txHash: b.txHash as `0x${string}`, from: '' })) : [];
  const now = snapshot?.updatedAt ?? Math.floor(Date.now() / 1000);
  const totals = snapshot ? burnTotals(burns, now) : null;
  const pace = snapshot ? burnPace(burns, now) : null;
  const dash = <Dash reason={reason} />;

  return (
    <div className={styles.page} data-testid="burn-page">
      <WbtTabs />
      <PageHead
        eyebrow="WBT · Burn"
        title="WBT burns"
        lede="Every WBT that WhiteBIT has burned, read from Ethereum: the running total, the pace and where it leads."
        meta={<span className={s.badge}>Verified on Ethereum</span>}
      />

      <TileRow>
        <Tile
          lead
          label="Burned so far"
          testId="burn-total"
          value={totals ? <>{compactWbt(totals.total)}<TileUnit>WBT</TileUnit></> : dash}
          note={totals?.first ? `in ${totals.count} burns since ${utcDate(totals.first.at)}` : undefined}
        />
        <Tile
          label={`Burned in ${new Date(now * 1000).getUTCFullYear()}`}
          testId="burn-year"
          value={totals ? <>{compactWbt(totals.thisYear)}<TileUnit>WBT</TileUnit></> : dash}
        />
        <Tile
          label="Pace"
          testId="burn-pace"
          value={pace ? <>{compactWbt(pace.perWeek)}<TileUnit>WBT / week</TileUnit></> : dash}
          note="average of the last 12 weeks"
        />
        <Tile
          label="Last burn"
          testId="burn-last"
          value={totals?.last ? <>{formatBurnWbt(totals.last.amount)}<TileUnit>WBT</TileUnit></> : dash}
          note={
            totals?.last ? (
              <a href={etherscanTx(totals.last.txHash)} target="_blank" rel="noopener noreferrer" className={s.txLink}>
                {utcDate(totals.last.at)} ↗
              </a>
            ) : undefined
          }
        />
      </TileRow>

      <Section title="Forecast" aside="Drag to any date" testId="burn-forecast-section">
        {totals && pace ? (
          <BurnForecast history={cumulativeBurns(burns)} total={totals.total} pace={pace} now={now} />
        ) : snapshot ? (
          <p className={s.hint}>A forecast needs twelve weeks of burns.</p>
        ) : (
          dash
        )}
      </Section>

      <Section title="Burns over time" testId="burn-chart-section">
        {snapshot ? <BurnChart burns={burns} now={now} /> : dash}
      </Section>

      <Section title="Every burn" aside="Linked to Etherscan" testId="burn-table-section">
        {snapshot ? <BurnTable burns={burns} /> : dash}
      </Section>

      <p className={s.disclaimer}>
        An unofficial page by Whitespace, not affiliated with WhiteBIT. Burns are read from Ethereum: transfers of the WBT
        token{' '}
        <a href={etherscanAddress(WBT_ETH_TOKEN)} target="_blank" rel="noopener noreferrer">
          {short(WBT_ETH_TOKEN)} ↗
        </a>{' '}
        to the zero address
        {snapshot?.burner ? (
          <>
            , all sent by WhiteBIT’s burn wallet{' '}
            <a href={etherscanAddress(snapshot.burner)} target="_blank" rel="noopener noreferrer">
              {short(snapshot.burner)} ↗
            </a>
          </>
        ) : null}
        . WBT also exists on other networks; this page counts the burns Ethereum records. The history refreshes hourly.
      </p>
    </div>
  );
}
