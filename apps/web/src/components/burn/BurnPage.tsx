'use client';

import { useBurnSnapshot } from '@/hooks/useBurnSnapshot';
import {
  ONE_OFF_BURNS,
  burnHistory,
  burnPace,
  burnTotals,
  burnValueUsd,
  compactUsd,
  compactWbt,
  cumulativeBurns,
  etherscanAddress,
  etherscanTx,
  formatBurnWbt,
  formatUsd,
  priceIndex,
  splitBurns,
  WBT_ETH_TOKEN,
  type Burn,
} from '@/lib/burn';
import { utcDate } from '@/lib/shareCard';
import { Dash, PageHead, Section, Tile, TileRow, TileUnit } from '../portfolio/AccountPage';
import styles from '../portfolio/accountPage.module.css';
import { WbtTabs } from '../wbt/WbtTabs';
import { BurnForecast } from './BurnForecast';
import { BurnHistory } from './BurnHistory';
import { BurnChart, BurnTable } from './BurnSections';
import s from './burn.module.css';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * /burn — every WBT burn WhiteBIT lists, read from Ethereum: totals in WBT and dollars, the
 * history to date, the pace, a forecast to any date, the weekly and monthly bars and every burn
 * transaction. Transfers WhiteBIT's own history leaves out are shown apart. Unofficial, and says so.
 */
export function BurnPage() {
  const { snapshot, error } = useBurnSnapshot();
  const reason = error ? 'the burn history could not be loaded' : 'loading the burn history';
  const all: Burn[] = snapshot ? snapshot.burns.map((b) => ({ at: b.at, amount: BigInt(b.amount), txHash: b.txHash as `0x${string}`, from: '' })) : [];
  const { regular: burns, oneOff } = splitBurns(all);
  const now = snapshot?.updatedAt ?? Math.floor(Date.now() / 1000);
  const totals = snapshot ? burnTotals(burns, now) : null;
  const pace = snapshot ? burnPace(burns, now) : null;
  const prices = snapshot?.prices ?? null;
  const priceAt = prices && prices.length ? priceIndex(prices) : null;
  const history = snapshot ? burnHistory(burns, prices, now) : [];
  const spent = history.at(-1)?.spent ?? null;
  const priceNow = snapshot?.priceNow ?? null;
  const worth = totals && priceNow !== null ? burnValueUsd(totals.total, priceNow) : null;
  const dash = <Dash reason={reason} />;
  const usdDash = snapshot ? <Dash reason="WBT prices from WhiteBIT could not be loaded" /> : dash;
  const oneOffTotal = oneOff.reduce((sum, b) => sum + b.amount, 0n);

  return (
    <div className={styles.page} data-testid="burn-page">
      <WbtTabs />
      <PageHead
        eyebrow="WBT · Burn"
        title="WBT burns"
        lede="Every WBT burn WhiteBIT lists, read from Ethereum: how much is gone, what it was worth, the pace and where it leads."
        meta={<span className={s.badge}>Verified on Ethereum</span>}
      />

      <TileRow>
        <Tile
          lead
          label="Burned so far"
          testId="burn-total"
          value={totals ? <>{compactWbt(totals.total)}<TileUnit>WBT</TileUnit></> : dash}
          note={totals?.first ? `in ${totals.count} ${totals.count === 1 ? 'burn' : 'burns'} since ${utcDate(totals.first.at)}` : undefined}
        />
        <Tile
          label="Value when burned"
          testId="burn-spent"
          value={spent !== null ? compactUsd(spent) : usdDash}
          note="each burn at the WBT price of its day"
        />
        <Tile
          label="Worth today"
          testId="burn-worth"
          value={worth !== null ? compactUsd(worth) : usdDash}
          note={priceNow !== null ? `at $${priceNow.toFixed(2)} per WBT` : undefined}
        />
      </TileRow>
      <TileRow>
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
                {utcDate(totals.last.at)}
                {priceAt ? ` · ${formatUsd(burnValueUsd(totals.last.amount, priceAt(totals.last.at) ?? 0))}` : ''} ↗
              </a>
            ) : undefined
          }
        />
      </TileRow>

      {totals && oneOff.length > 0 ? (
        <p className={s.oneOff} data-testid="burn-oneoff">
          Not counted above, because WhiteBIT’s burn history does not list them:{' '}
          {oneOff.map((b, i) => (
            <span key={b.txHash}>
              {i > 0 ? '; ' : ''}
              <a href={etherscanTx(b.txHash)} target="_blank" rel="noopener noreferrer">
                {(ONE_OFF_BURNS[b.txHash.toLowerCase()] ?? 'A transfer').toLowerCase()} of {formatBurnWbt(b.amount)} WBT on {utcDate(b.at)} ↗
              </a>
            </span>
          ))}
          . With them, {compactWbt(totals.total + oneOffTotal)} WBT has gone to the zero address.
        </p>
      ) : null}

      <Section title="Burned to date" aside="Hover, tap or use the arrow keys" testId="burn-history-section">
        {snapshot ? <BurnHistory points={history} /> : dash}
      </Section>

      <Section title="Forecast" aside="Drag to any date" testId="burn-forecast-section">
        {totals && pace ? (
          <BurnForecast history={cumulativeBurns(burns)} total={totals.total} pace={pace} now={now} />
        ) : snapshot ? (
          <p className={s.hint}>A forecast needs twelve weeks of burns.</p>
        ) : (
          dash
        )}
      </Section>

      <Section title="Burns per month" aside="Drag the handles to zoom" testId="burn-chart-section">
        {snapshot ? <BurnChart burns={burns} now={now} priceAt={priceAt} /> : dash}
      </Section>

      <Section title="Every burn" aside="Linked to Etherscan" testId="burn-table-section">
        {snapshot ? <BurnTable burns={burns} priceAt={priceAt} /> : dash}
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
        . Dollar figures use the day’s average WBT/USDT price on WhiteBIT’s market, from its public API, so they can
        differ a little from the equivalent WhiteBIT’s own burn page shows. WBT also exists on other networks; this page
        counts the burns Ethereum records. The history refreshes hourly.
      </p>
    </div>
  );
}
