import type { Metadata } from 'next';
import { SoulsPage } from '@/components/souls/SoulsPage';

export const metadata: Metadata = {
  title: 'SoulDrop — Whitespace',
  description:
    'Check the WhiteBIT SoulDrop of any wallet or Soul ID and claim it in one click from the official contract on Whitechain. Rates by level, a reward calculator, top holders and live claims.',
};

/** /souls — the SoulDrop page. Everything it shows and does: components/souls/. */
export default function Souls() {
  return <SoulsPage />;
}
