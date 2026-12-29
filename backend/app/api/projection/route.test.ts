import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const redisMocks = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  lpush: vi.fn(),
  ltrim: vi.fn(),
  lrange: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/lib/redis', () => ({
  redisOps: {
    get: redisMocks.get,
    set: redisMocks.set,
    lpush: redisMocks.lpush,
    ltrim: redisMocks.ltrim,
    lrange: redisMocks.lrange,
    delete: vi.fn(),
    exists: vi.fn(),
    expire: vi.fn(),
    ttl: vi.fn(),
  },
  redisKeys: {
    recurring: (id: string) => `mt:recurring:${id}`,
    settings: (id: string) => `mt:settings:${id}`,
    snapshot: (id: string) => `mt:snapshot:${id}`,
    snapshotAssistant: (id: string) => `mt:snapshot:assistant:${id}`,
    snapshotHistory: (id: string) => `mt:snapshot:history:${id}`,
    user: { byEmail: (e: string) => `mt:user:${e}`, byId: (id: string) => `mt:user:id:${id}` },
  },
}));

import { GET } from './route';
import {
  DEC29_AS_OF,
  DEC29_PAYCHECK_ANCHOR,
  DEC29_PROJECTION_INPUTS,
  DEC29_RECURRING,
  DEC29_SETTINGS,
  DEC29_START_BALANCE,
} from '@/lib/fixtures/dec29ProjectionFixture';

describe('GET /api/projection', () => {
  const originalToken = process.env.MT_PUSH_TOKEN;
  const originalEmail = process.env.MT_PUSH_DEFAULT_USER_EMAIL;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MT_PUSH_TOKEN = 'test-push-secret-token';
    process.env.MT_PUSH_DEFAULT_USER_EMAIL = 'test@example.com';

    redisMocks.get.mockImplementation(async (key: string) => {
      if (key === 'mt:user:test@example.com') {
        return JSON.stringify({ id: 'user-1', email: 'test@example.com' });
      }
      if (key === 'mt:snapshot:assistant:user-1') {
        return JSON.stringify({
          userId: 'user-1',
          email: 'test@example.com',
          receivedAt: '2026-12-29T12:00:00.000Z',
          snapshot: {
            as_of: DEC29_AS_OF,
            current_available_balance: DEC29_START_BALANCE,
            next_bonus_date: '2027-01-29',
            following_bonus_date: '2027-04-23',
            projected_low_to_bonus: { amount: 0, date: '2026-12-29' },
            topoff_needed_after_bonus: 0,
            low_after_topoff: { amount: 0, date: '2026-12-29' },
            status: 'on_track',
            topoff_needed_now: 0,
            bills: [],
            paycheck_anchor_friday: DEC29_PAYCHECK_ANCHOR,
            projection_inputs: DEC29_PROJECTION_INPUTS,
            min_balance: 500,
            topoff_round_up: 100,
          },
        });
      }
      if (key === 'mt:settings:user-1') {
        return JSON.stringify(DEC29_SETTINGS);
      }
      if (key === 'mt:recurring:user-1') {
        return JSON.stringify(DEC29_RECURRING);
      }
      return null;
    });
  });

  afterEach(() => {
    process.env.MT_PUSH_TOKEN = originalToken;
    process.env.MT_PUSH_DEFAULT_USER_EMAIL = originalEmail;
  });

  it('8. returns 401 without the push token', async () => {
    const req = new NextRequest('http://localhost/api/projection');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('returns the engine projection with a valid push token', async () => {
    const req = new NextRequest('http://localhost/api/projection?today=2026-12-29', {
      headers: { Authorization: 'Bearer test-push-secret-token' },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.today).toBe('2026-12-29');
    expect(body.low_before_next_bonus).toEqual({ amount: 537.78, date: '2027-01-28' });
    expect(body.topoff_needed_now).toBe(0);
    expect(body.topoff_needed_now_by).toBeNull();
    expect(body.status).toBe('on_track');
    expect(body.engine_version).toBeTruthy();
    expect(body.owed).toEqual([]);
  });
});
