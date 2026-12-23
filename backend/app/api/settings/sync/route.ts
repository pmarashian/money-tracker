import { NextRequest, NextResponse } from 'next/server';
import { requirePushIngestUser } from '@/lib/pushIngest';
import {
  getUserSettings,
  parseAssistantSettingsUpdate,
  updateUserSettings,
} from '@/lib/settings';
import { triggerSnapshotRecompute } from '@/lib/snapshotRecomputeTrigger';

/**
 * GET /api/settings/sync — read projection settings (Bearer MT_PUSH_TOKEN).
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requirePushIngestUser(request);
  if (auth instanceof NextResponse) {
    return auth;
  }

  const settings = await getUserSettings(auth.userId);
  return NextResponse.json({
    ok: true,
    email: auth.email,
    userId: auth.userId,
    settings,
  });
}

/**
 * PATCH /api/settings/sync — partial update of projection settings (Bearer MT_PUSH_TOKEN).
 */
export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const auth = await requirePushIngestUser(request);
  if (auth instanceof NextResponse) {
    return auth;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON in request body' }, { status: 400 });
  }

  const parsed = parseAssistantSettingsUpdate(body);
  if ('error' in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const settings = await updateUserSettings(auth.userId, parsed.updates);
    await triggerSnapshotRecompute(auth.userId, auth.email);
    return NextResponse.json({
      ok: true,
      email: auth.email,
      userId: auth.userId,
      settings,
    });
  } catch (error) {
    if (error instanceof Error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
