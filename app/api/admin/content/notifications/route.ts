import { NextRequest, NextResponse } from 'next/server';
import { contentDeskRepository } from '@/repositories/contentDesk.repository';
import { contentFounder } from '@/lib/content/founder';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';

// GET  /api/admin/content/notifications — the founder's unread content notifications (the admin bell).
// POST /api/admin/content/notifications — marks them read (opening the Content screen does this).
async function handleGET() {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  if (!who.userId) return NextResponse.json({ success: true, data: [] });
  try {
    return NextResponse.json({ success: true, data: await contentDeskRepository.unreadContentNotifications(who.userId) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(_req: NextRequest) {
  const who = await contentFounder();
  if ('refused' in who) return who.refused;
  try {
    if (who.userId) await contentDeskRepository.markContentNotificationsRead(who.userId);
    return NextResponse.json({ success: true });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
