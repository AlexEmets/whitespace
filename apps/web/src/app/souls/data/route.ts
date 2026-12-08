import { NextResponse } from 'next/server';
import { getSoulsSnapshot } from '@/lib/soulsData';

/** GET /souls/data — the cached public snapshot behind /souls (see lib/soulsData.ts). */
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const snapshot = await getSoulsSnapshot();
    return NextResponse.json(snapshot, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch {
    return NextResponse.json({ error: 'souls data unavailable' }, { status: 503 });
  }
}
