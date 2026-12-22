'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useAccount } from 'wagmi';
import { useSoulClaim } from '@/hooks/useSoulClaim';
import { useSoulDrop } from '@/hooks/useSoulDrop';
import {
  MAX_LEVEL,
  MIN_HOLD,
  SOULDROP_ADDRESS,
  explorerAddressUrl,
  explorerTxUrl,
  formatCountdown,
  formatPeriodRate,
  formatWbt,
  parseSoulQuery,
  periodProgress,
  periodReward,
  soulStatus,
  type SoulQuery,
} from '@/lib/souls';
import { utcDate } from '@/lib/shareCard';
import s from './souls.module.css';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

const sameQuery = (a: SoulQuery, b: SoulQuery | undefined) =>
  a.kind === 'wallet' ? b?.kind === 'wallet' && a.address === b.address : b?.kind === 'soul' && a.soulId === b.soulId;

/** Seconds since epoch, ticking once a second, for the live countdown. */
function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const PHASE_LABEL: Record<string, string> = {
  checking: 'Checking…',
  switching: 'Switch to Whitechain in your wallet…',
  signing: 'Confirm in your wallet…',
  confirming: 'Claiming…',
};

/**
 * Look up a SoulDrop by wallet or Soul ID and, for the connected wallet, claim it. Reading needs
 * no wallet; claiming sends `SoulDrop.claim()` from a wallet linked to the soul, and only that.
 */
export function SoulCheck({ onLevel }: { onLevel?: (level: number | null, hold: bigint | null) => void }) {
  const { address: connected, isConnected } = useAccount();
  const [input, setInput] = useState('');
  const [target, setTarget] = useState<SoulQuery | undefined>();
  const [inputError, setInputError] = useState<string | null>(null);
  const now = useNow();

  // A wallet that connects fills an empty field once; whatever the visitor typed stays.
  useEffect(() => {
    if (!connected) return;
    setInput((cur) => (cur === '' ? connected : cur));
    setTarget((cur) => cur ?? { kind: 'wallet', address: connected });
  }, [connected]);

  const drop = useSoulDrop(target);
  const claim = useSoulClaim(drop.refetch);

  const info = drop.info;
  const status = info && drop.verified !== undefined ? soulStatus(info, drop.verified) : info?.soulId === 0n ? 'no-soul' : null;

  useEffect(() => {
    onLevel?.(info && info.soulId > 0n ? Number(info.holdLevel) : null, info && info.soulId > 0n ? info.holdWbtAmount : null);
  }, [info, onLevel]);

  const lookUp = (e: FormEvent) => {
    e.preventDefault();
    const query = parseSoulQuery(input);
    if (!query) {
      setInputError('Enter a wallet address (0x and 40 characters) or a Soul ID, like 1337.');
      return;
    }
    setInputError(null);
    claim.reset();
    // The same question again is a retry: its query key is unchanged, so nothing refetches by itself.
    if (sameQuery(query, target)) drop.refetch();
    setTarget(query);
  };

  // The contract pays whichever linked wallet calls claim(), not only the soul's primary one.
  const isOwnWallet = Boolean(connected && drop.wallets.some((w) => w.toLowerCase() === connected.toLowerCase()));

  return (
    <div className={s.check} data-testid="soul-check">
      <form className={s.lookup} onSubmit={lookUp}>
        <label htmlFor="soul-address" className="mono-upper">
          Wallet or Soul ID
        </label>
        <div className={s.lookupRow}>
          <input
            id="soul-address"
            className={s.lookupInput}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="0x… or a Soul ID, like 1337"
            spellCheck={false}
            autoComplete="off"
            data-testid="soul-address"
          />
          <button type="submit" className={s.lookupButton} data-testid="soul-lookup">
            Check
          </button>
        </div>
        {connected && target && !drop.loading && !isOwnWallet ? (
          <button type="button" className={s.linkButton} onClick={() => { setInput(connected); setInputError(null); setTarget({ kind: 'wallet', address: connected }); claim.reset(); }}>
            Use my wallet ({short(connected)})
          </button>
        ) : null}
        {inputError ? <p className={s.inputError}>{inputError}</p> : null}
      </form>

      {!target ? (
        <p className={s.hint}>Paste any wallet or Soul ID, or connect your wallet, to see its SoulDrop.</p>
      ) : drop.error ? (
        <p className={s.error} role="alert">Could not read Whitechain right now. Try again in a moment.</p>
      ) : drop.missing && target.kind === 'soul' ? (
        <div className={s.result} data-testid="soul-missing">
          <h3 className={s.resultTitle}>There is no Soul #{target.soulId.toString()}</h3>
          <p className={s.note}>No WB Soul has this ID yet. Check the number, or look up the wallet instead.</p>
        </div>
      ) : drop.loading || !status ? (
        <p className={s.hint} data-testid="soul-loading">Reading Whitechain…</p>
      ) : status === 'no-soul' ? (
        <div className={s.result} data-testid="soul-none">
          <h3 className={s.resultTitle}>No WB Soul on this wallet</h3>
          <p className={s.note}>
            SoulDrop is paid to verified WB Souls holding 10 WBT or more. Create yours in your WhiteBIT account, link this
            wallet to it, and check again.{' '}
            <a href="https://whitebit.com/wb-soul" target="_blank" rel="noopener noreferrer">
              About WB Soul ↗
            </a>
          </p>
        </div>
      ) : (
        <div className={s.result} data-testid={`soul-${status}`}>
          <div className={s.ready}>
            <span className="mono-upper">Ready to claim</span>
            <strong className={info!.availableUnclaimedReward > 0n ? 'pos' : undefined} data-testid="soul-available">
              {formatWbt(info!.availableUnclaimedReward, 4)} WBT
            </strong>
          </div>

          <dl className={s.facts}>
            <div>
              <dt>Soul</dt>
              <dd data-testid="soul-id">#{info!.soulId.toString()}</dd>
            </div>
            <div>
              <dt>On hold</dt>
              <dd>{formatWbt(info!.holdWbtAmount)} WBT</dd>
            </div>
            <div>
              <dt>Level</dt>
              <dd data-testid="soul-level">{info!.holdLevel.toString()} of {MAX_LEVEL}</dd>
            </div>
            <div>
              <dt>Rate</dt>
              <dd>{drop.percent !== undefined ? `${formatPeriodRate(drop.percent)} / 30 days` : '—'}</dd>
            </div>
            <div>
              <dt>Next reward</dt>
              <dd data-testid="soul-next">
                {info!.holdWbtAmount >= MIN_HOLD && drop.percent !== undefined
                  ? `≈ ${formatWbt(periodReward(info!.holdWbtAmount, drop.percent), 4)} WBT`
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>Last claim</dt>
              <dd>{drop.claimedAt ? utcDate(Number(drop.claimedAt)) : 'never'}</dd>
            </div>
          </dl>

          <p className={s.wallets} data-testid="soul-wallets">
            {drop.wallets.length > 1 ? 'Linked wallets' : 'Linked wallet'}
            {drop.wallets.map((w) => (
              <a key={w} href={explorerAddressUrl(w)} target="_blank" rel="noopener noreferrer" title={w}>
                {short(w)} ↗
              </a>
            ))}
          </p>

          {info!.holdWbtAmount >= MIN_HOLD && info!.nextRewardAt > 0n ? (
            <PeriodBar nextRewardAt={Number(info!.nextRewardAt)} now={now} />
          ) : null}

          {status === 'not-verified' ? (
            <p className={s.note}>This WB Soul is not verified yet. Finish verification on WhiteBIT, then claim here.</p>
          ) : status === 'below-min' ? (
            <p className={s.note}>Hold at least 10 WBT on this Soul to start earning. It holds {formatWbt(info!.holdWbtAmount)} WBT.</p>
          ) : status === 'waiting' ? (
            <p className={s.note}>Nothing to claim yet. The next reward is ready to claim when this period ends.</p>
          ) : null}

          {status === 'claimable' ? (
            <div className={s.claimBox}>
              {!isConnected ? (
                <p className={s.note} data-testid="soul-connect">Connect a wallet linked to this Soul (top right) to claim.</p>
              ) : !isOwnWallet ? (
                <p className={s.note} data-testid="soul-not-yours">
                  Only a wallet linked to this Soul can claim. Connect {drop.wallets.map(short).join(' or ')} to claim it.
                </p>
              ) : claim.phase === 'done' ? (
                <p className={s.success} data-testid="soul-claimed">
                  Claimed {claim.amount !== undefined ? formatWbt(claim.amount, 4) : ''} WBT.{' '}
                  <a href={explorerTxUrl(claim.txHash!)} target="_blank" rel="noopener noreferrer">
                    View transaction ↗
                  </a>
                </p>
              ) : (
                <button
                  type="button"
                  className={`btn-primary ${s.claimButton}`}
                  onClick={() => void claim.claim()}
                  disabled={claim.busy}
                  data-testid="soul-claim"
                >
                  {PHASE_LABEL[claim.phase] ?? `Claim ${formatWbt(info!.availableUnclaimedReward, 4)} WBT`}
                </button>
              )}
              {claim.phase === 'failed' ? (
                <p className={s.error} role="alert" data-testid="soul-claim-error">
                  {claim.error}
                </p>
              ) : null}
            </div>
          ) : null}

          <p className={s.safety}>
            Claiming sends one transaction: <code>claim()</code> on the official SoulDrop contract{' '}
            <a href={explorerAddressUrl(SOULDROP_ADDRESS)} target="_blank" rel="noopener noreferrer">
              {short(SOULDROP_ADDRESS)} ↗
            </a>
            . No approvals, no signatures, nothing else. The reward goes to the wallet that claims.
          </p>
        </div>
      )}
    </div>
  );
}

/** The running 30-day reward period: how much of it has passed and how long is left. */
function PeriodBar({ nextRewardAt, now }: { nextRewardAt: number; now: number }) {
  const { elapsed, day, left } = periodProgress(nextRewardAt, now);
  return (
    <div className={s.levelBar} data-testid="soul-period">
      <div className={s.periodHead}>
        <span>Reward period</span>
        <span data-testid="soul-period-left">{left > 0 ? `${formatCountdown(left)} left` : 'ready now'}</span>
      </div>
      <div
        className={s.levelTrack}
        role="progressbar"
        aria-label="Reward period"
        aria-valuemin={0}
        aria-valuemax={30}
        aria-valuenow={day}
      >
        <div className={s.levelFill} style={{ width: `${(elapsed * 100).toFixed(1)}%` }} />
      </div>
      <p className={s.levelNote} data-testid="soul-period-day">
        Day {day} of 30 · next reward on {utcDate(nextRewardAt)}
      </p>
    </div>
  );
}
