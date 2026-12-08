// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const snapshot = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/soulsData', () => ({ getSoulsSnapshot: snapshot.get }));

import { GET } from '@/app/souls/data/route';

afterEach(() => {
  snapshot.get.mockReset();
});

describe('GET /souls/data', () => {
  it('returns the snapshot, cacheable for a minute', async () => {
    snapshot.get.mockResolvedValue({ updatedAt: 1, totals: { souls: '22058' } });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    expect(await res.json()).toEqual({ updatedAt: 1, totals: { souls: '22058' } });
  });

  it('is a 503 when no snapshot could be built at all', async () => {
    snapshot.get.mockRejectedValue(new Error('rpc down'));
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'souls data unavailable' });
  });
});
