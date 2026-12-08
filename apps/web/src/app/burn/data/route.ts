import { NextResponse } from 'next/server';
import { getBurnSnapshot } from '@/lib/burnData';

/** GET /burn/data — every WBT burn on Ethereum, cached (see lib/burnData.ts). */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const snapshot = await getBurnSnapshot();
    return NextResponse.json(snapshot, { headers: { 'Cache-Control': 'public, max-age=300' } });
  } catch {
    return NextResponse.json({ error: 'burn data unavailable' }, { status: 503 });
  }
}
