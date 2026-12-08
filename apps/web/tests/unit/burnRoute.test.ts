// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const snapshot = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/burnData', () => ({ getBurnSnapshot: snapshot.get }));

import { GET } from '@/app/burn/data/route';

afterEach(() => {
  snapshot.get.mockReset();
});

describe('GET /burn/data', () => {
  it('returns the burn history, cacheable for five minutes', async () => {
    snapshot.get.mockResolvedValue({ updatedAt: 1, burns: [], burner: null });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    expect(await res.json()).toEqual({ updatedAt: 1, burns: [], burner: null });
  });

  it('is a 503 when no history could be loaded at all', async () => {
    snapshot.get.mockRejectedValue(new Error('blockscout down'));
    const res = await GET();
    expect(res.status).toBe(503);
  });
});
