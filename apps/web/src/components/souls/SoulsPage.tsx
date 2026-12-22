'use client';

import { useCallback, useState } from 'react';
import { useSoulsSnapshot } from '@/hooks/useSoulsSnapshot';
import { CHART_WEEKS } from '@/lib/souls';
import { PageHead, Section } from '../portfolio/AccountPage';
import { WbtTabs } from '../wbt/WbtTabs';
import styles from '../portfolio/accountPage.module.css';
import { SoulCalculator } from './SoulCalculator';
import { SoulCheck } from './SoulCheck';
import { ClaimsChart, LevelTable, RecentClaims, SoulLeaderboard, SoulStats } from './SoulsSections';
import s from './souls.module.css';

/**
 * /souls — WhiteBIT's SoulDrop, made easy: check any wallet or Soul ID, claim in one click from the
 * official contract, and see the whole programme at a glance. Unofficial, and says so.
 */
export function SoulsPage() {
  const { snapshot, error } = useSoulsSnapshot();
  const [mine, setMine] = useState<{ level: number | null; hold: bigint | null }>({ level: null, hold: null });
  const onLevel = useCallback((level: number | null, hold: bigint | null) => setMine({ level, hold }), []);
  const reason = error ? 'the SoulDrop data could not be loaded' : 'loading the SoulDrop data';
  const rates = snapshot?.rates ? snapshot.rates.map((r) => BigInt(r.percent)) : null;
  const now = snapshot?.updatedAt ?? Math.floor(Date.now() / 1000);

  return (
    <div className={styles.page} data-testid="souls-page">
      <WbtTabs />
      <PageHead
        eyebrow="WB Soul · SoulDrop"
        title="Claim your SoulDrop"
        lede="Check the SoulDrop of any wallet or Soul ID and claim it in one click, straight from the official contract. No explorer, no copying addresses."
        meta={<span className={s.badge}>Whitechain mainnet</span>}
      />

      <div className={s.hero}>
        <SoulCheck onLevel={onLevel} />
        <SoulCalculator rates={rates} start={mine.hold} />
      </div>

      <SoulStats snapshot={snapshot} reason={reason} />

      <Section title="Reward rate by level" aside="Per 30-day period" testId="souls-levels-section">
        <LevelTable rates={snapshot ? snapshot.rates : null} current={mine.level} />
      </Section>

      <Section title="WBT claimed per week" aside="Last 12 weeks" testId="souls-chart-section">
        {snapshot ? <ClaimsChart weekly={snapshot.weekly} full={CHART_WEEKS} /> : <p className={s.hint}>Loading…</p>}
      </Section>

      <div className={s.twoCol}>
        <Section title="Top holders" testId="souls-leaderboard-section">
          {snapshot ? <SoulLeaderboard rows={snapshot.leaderboard} /> : <p className={s.hint}>Loading…</p>}
        </Section>
        <Section title="Latest claims" testId="souls-recent-section">
          {snapshot ? <RecentClaims claims={snapshot.recentClaims} now={now} /> : <p className={s.hint}>Loading…</p>}
        </Section>
      </div>

      <p className={s.disclaimer}>
        An unofficial tool by Whitespace, not affiliated with WhiteBIT. Every number is read from Whitechain mainnet, which
        stays the source of truth; totals refresh every few minutes. Claiming calls the official SoulDrop contract
        directly from your wallet.
      </p>
    </div>
  );
}
