import type { Metadata } from 'next';
import { BurnPage } from '@/components/burn/BurnPage';

export const metadata: Metadata = {
  title: 'WBT burns — Whitespace',
  description:
    'Every WBT that WhiteBIT has burned, read from Ethereum: the running total, the weekly pace, a forecast to any date and every burn transaction.',
};

/** /burn — the WBT burn page. Everything it shows: components/burn/. */
export default function Burn() {
  return <BurnPage />;
}
