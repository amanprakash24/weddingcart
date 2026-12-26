import { NextRequest, NextResponse } from 'next/server';
import { contentDeskService } from '@/services/contentDesk.service';
import { contentAgentService } from '@/services/contentAgent.service';
import { contentFounder } from '@/lib/content/founder';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';

// GET  /api/admin/content — connected accounts, draft articles not yet scheduled, and the queue.
// POST /api/admin/content — { action: 'add-posts', posts | pasted } · { action: 'add-blog', blogId, scheduledFor }
//      · { action: 'approve-week', weekOf } · { action: 'disconnect', platform }.
// Founder only (lib/content/founder.ts); services/contentDesk.service.ts has the rules.
const noStore = { 'Cache-Control': 'no-store' };
export const maxDuration = 300; // "run-agent" writes and draws a post

async function handleGET() {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  try {
    const [status, items] = await Promise.all([contentDeskService.status(), contentDeskService.list()]);
    return NextResponse.json({ success: true, data: { ...status, items } }, { headers: noStore });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest) {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  try {
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    const author = { id: who.userId, name: who.name };
    switch (body.action) {
      case 'add-posts':
        return NextResponse.json({ success: true, data: { added: await contentDeskService.addPosts({ posts: body.posts, pasted: body.pasted }, author) } }, { headers: noStore });
      case 'add-blog':
        await contentDeskService.addBlog({ blogId: body.blogId, scheduledFor: body.scheduledFor, note: body.note }, author);
        return NextResponse.json({ success: true }, { headers: noStore });
      case 'approve-week':
        return NextResponse.json({ success: true, data: await contentDeskService.approveWeek(body.weekOf, who.userId) }, { headers: noStore });
      case 'run-agent':
        if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ success: false, error: 'The drafting agent is not set up yet.' }, { status: 503 });
        return NextResponse.json({ success: true, data: await (await contentAgentService()).runDaily() }, { headers: noStore });
      case 'disconnect':
        if (body.platform !== 'INSTAGRAM' && body.platform !== 'FACEBOOK') return NextResponse.json({ success: false, error: 'Unknown account' }, { status: 400 });
        await contentDeskService.disconnect(body.platform);
        return NextResponse.json({ success: true }, { headers: noStore });
      default:
        return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
    }
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
