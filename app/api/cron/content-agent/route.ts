import { NextRequest, NextResponse } from 'next/server';
import { contentAgentService } from '@/services/contentAgent.service';
import { platformScoped } from '@/lib/ownership/entry';
import { cronAuthorised } from '@/lib/content/cronAuth';

// GET /api/cron/content-agent — the daily drafting agent (vercel.json crons, once a day). Writes tomorrow's Instagram +
// Facebook DRAFTS and notifies the founder; it never approves or publishes. Needs "Authorization: Bearer <CRON_SECRET>"
// and ANTHROPIC_API_KEY on the server.
export const maxDuration = 300;

async function handleGET(req: NextRequest) {
  if (!cronAuthorised(req)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ success: false, error: 'The drafting agent is not set up (ANTHROPIC_API_KEY).' }, { status: 503 });
  try {
    const r = await (await contentAgentService()).runDaily();
    return NextResponse.json({ success: true, data: r }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[content agent]', err instanceof Error ? err.message : err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message.slice(0, 300) : 'The agent run failed' }, { status: 500 });
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
