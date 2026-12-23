import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

const authMock = vi.hoisted(() =>
  vi.fn(async () => ({ userId: 'user-1', email: 'you@example.com' }))
);
const getSettingsMock = vi.hoisted(() => vi.fn());
const updateSettingsMock = vi.hoisted(() => vi.fn());
const recomputeMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/pushIngest', () => ({
  requirePushIngestUser: authMock,
}));

vi.mock('@/lib/settings', async () => {
  const actual = await vi.importActual<typeof import('@/lib/settings')>('@/lib/settings');
  return {
    ...actual,
    getUserSettings: getSettingsMock,
    updateUserSettings: updateSettingsMock,
  };
});

vi.mock('@/lib/snapshotRecomputeTrigger', () => ({
  triggerSnapshotRecompute: recomputeMock,
}));

import { GET, PATCH } from './route';

const sampleSettings = {
  balance: 1000,
  paycheckAmount: 2000,
  nextBonusDate: '2026-10-31',
  nextPaycheckDate: '2026-10-17',
  timezone: 'America/New_York',
  minBalance: 500,
};

describe('/api/settings/sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ userId: 'user-1', email: 'you@example.com' });
    getSettingsMock.mockResolvedValue(sampleSettings);
    updateSettingsMock.mockImplementation(async (_userId: string, updates: object) => ({
      ...sampleSettings,
      ...updates,
    }));
    recomputeMock.mockResolvedValue(undefined);
  });

  it('GET returns settings for assistant token user', async () => {
    const request = new NextRequest('http://localhost/api/settings/sync', { method: 'GET' });
    const response = await GET(request);
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.ok).toBe(true);
    expect(json.userId).toBe('user-1');
    expect(json.settings.paycheckAmount).toBe(2000);
    expect(getSettingsMock).toHaveBeenCalledWith('user-1');
  });

  it('GET returns 401 when assistant auth fails', async () => {
    authMock.mockResolvedValueOnce(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) as never
    );
    const request = new NextRequest('http://localhost/api/settings/sync', { method: 'GET' });
    const response = await GET(request);
    expect(response.status).toBe(401);
  });

  it('PATCH updates projection settings and recomputes snapshot', async () => {
    const request = new NextRequest('http://localhost/api/settings/sync', {
      method: 'PATCH',
      body: JSON.stringify({
        paycheckAmount: 2150,
        nextPaycheckDate: '2026-10-17',
        nextBonusDate: '2026-10-31',
        minBalance: 500,
      }),
      headers: { 'content-type': 'application/json' },
    });

    const response = await PATCH(request);
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.ok).toBe(true);
    expect(updateSettingsMock).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        paycheckAmount: 2150,
        nextPaycheckDate: '2026-10-17',
        nextBonusDate: '2026-10-31',
        minBalance: 500,
      })
    );
    expect(recomputeMock).toHaveBeenCalledWith('user-1', 'you@example.com');
    expect(json.settings.paycheckAmount).toBe(2150);
  });

  it('PATCH returns 401 for missing/invalid assistant token', async () => {
    authMock.mockResolvedValueOnce(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) as never
    );
    const request = new NextRequest('http://localhost/api/settings/sync', {
      method: 'PATCH',
      body: JSON.stringify({ paycheckAmount: 2100 }),
      headers: { 'content-type': 'application/json' },
    });
    const response = await PATCH(request);
    expect(response.status).toBe(401);
    expect(updateSettingsMock).not.toHaveBeenCalled();
  });

  it('PATCH returns 400 for empty body', async () => {
    const request = new NextRequest('http://localhost/api/settings/sync', {
      method: 'PATCH',
      body: JSON.stringify({}),
      headers: { 'content-type': 'application/json' },
    });
    const response = await PATCH(request);
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.error).toMatch(/at least one/i);
  });
});
