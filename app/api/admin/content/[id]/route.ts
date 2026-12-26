import { NextRequest, NextResponse } from 'next/server';
import { contentDeskService } from '@/services/contentDesk.service';
import { contentFounder } from '@/lib/content/founder';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';
import { readJsonBody } from '@/lib/readJsonBody';

// PATCH /api/admin/content/<id> — { action: 'edit', caption?, imageUrls?, videoUrl?, scheduledFor?, note? } · 'approve' ·
//       'unapprove' · 'cancel' · 'publish-now'. Founder only; services/contentDesk.service.ts has the rules.
const noStore = { 'Cache-Control': 'no-store' };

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
