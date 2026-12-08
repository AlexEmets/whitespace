'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import s from './wbt.module.css';

const TABS = [
  { href: '/souls', label: 'SoulDrop', testId: 'wbt-tab-souls' },
  { href: '/burn', label: 'Burn', testId: 'wbt-tab-burn' },
];

/** The WBT section's two pages, side by side above each of them. */
export function WbtTabs() {
  const pathname = usePathname();
  return (
    <nav className={s.tabs} aria-label="WBT">
      {TABS.map((t) => {
        const active = pathname?.startsWith(t.href) ?? false;
        return (
          <Link key={t.href} href={t.href} className={active ? s.active : undefined} aria-current={active ? 'page' : undefined} data-testid={t.testId}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
