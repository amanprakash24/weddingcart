import { NextRequest, NextResponse } from 'next/server';
import { contentDeskService } from '@/services/contentDesk.service';
import { contentAgentService } from '@/services/contentAgent.service';
import { contentFounder } from '@/lib/content/founder';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';

// PATCH /api/admin/content/<id> — { action: 'edit', caption?, imageUrls?, videoUrl?, scheduledFor?, note? } · 'approve' ·
//       'unapprove' · 'cancel' · 'publish-now' · 'reject' (reason) · 'revise' (the agent writes a new version of a rejected draft). Founder only; services/contentDesk.service.ts has the rules.
const noStore = { 'Cache-Control': 'no-store' };
export const maxDuration = 300; // "revise" writes and draws a new post

async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  try {
    const { id } = await params;
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    switch (body.action) {
      case 'edit':
        await contentDeskService.edit(id, { caption: body.caption, imageUrls: body.imageUrls, videoUrl: body.videoUrl, scheduledFor: body.scheduledFor, note: body.note });
        break;
      case 'approve':
        await contentDeskService.approve(id, who.userId);
        break;
      case 'unapprove':
        await contentDeskService.unapprove(id);
        break;
      case 'cancel':
        await contentDeskService.cancel(id);
        break;
      case 'reject':
        await contentDeskService.reject(id, body.reason);
        break;
      case 'revise':
        if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ success: false, error: 'The drafting agent is not set up yet.' }, { status: 503 });
        return NextResponse.json({ success: true, data: await (await contentAgentService()).revise(id) }, { headers: noStore });
      case 'publish-now':
        return NextResponse.json({ success: true, data: await contentDeskService.publishNow(id) }, { headers: noStore });
      default:
        return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
    }
    return NextResponse.json({ success: true }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PATCH = platformScoped(handlePATCH);
