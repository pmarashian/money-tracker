import { NextRequest, NextResponse } from 'next/server';
import { requirePushIngestUser } from '@/lib/pushIngest';
import { computeProjectionForUser } from '@/lib/snapshotRecompute';

/**
 * GET /api/projection
 * Assistant-readable Chase bill-coverage projection (Bearer MT_PUSH_TOKEN).
 * Optional query: today=YYYY-MM-DD (defaults to as_of date / user timezone today).
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const auth = await requirePushIngestUser(request);
  if (auth instanceof NextResponse) {
    return auth;
  }

  const todayParam = request.nextUrl.searchParams.get('today') ?? undefined;
  if (todayParam && !/^\d{4}-\d{2}-\d{2}$/.test(todayParam)) {
    return NextResponse.json(
      { error: 'today must be YYYY-MM-DD' },
      { status: 400 }
    );
  }

  const result = await computeProjectionForUser(auth.userId, todayParam);
  if (!result) {
    return NextResponse.json(
      { error: 'No assistant baseline available to project from' },
      { status: 404 }
    );
  }

  return NextResponse.json(result);
}
