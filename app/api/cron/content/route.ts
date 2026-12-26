import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { contentDeskService } from '@/services/contentDesk.service';
import { platformScoped } from '@/lib/ownership/entry';

// GET /api/cron/content — the scheduled run (every 15 minutes, .github/workflows/content-desk.yml): publishes approved
// content-desk items whose time has come and keeps the Instagram token fresh. Needs "Authorization: Bearer <CRON_SECRET>";
// without CRON_SECRET set on the server it refuses everything. Publishes only what the founder approved.
export const maxDuration = 300;

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(req.headers.get('authorization') ?? '');
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

async function handleGET(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json({ success: true, data: await contentDeskService.runDue() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[content desk run]', err instanceof Error ? err.message : err);
    return NextResponse.json({ success: false, error: 'The run failed' }, { status: 500 });
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
