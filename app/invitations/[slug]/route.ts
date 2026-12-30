import { NextRequest, NextResponse } from 'next/server';
import { platformScoped } from '@/lib/ownership/entry';
import { HOLDING_PAGE, invitationFolder } from '@/lib/invitations/pages';
import { readInvitation } from '@/lib/invitations/file';
import { invitationSwitchService } from '@/services/invitationSwitch.service';

// /invitations/<name> — a client's digital invitation, or the "Under Construction" page while staff have it turned off
// (services/invitationSwitch.service.ts). Never cached, so the switch works at once. Its pictures are served straight from public/.
const HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } as const;
const NOT_FOUND = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Invitation not found | Shaadi Shopping</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#F7F1E8;color:#4B2448;font:18px/1.6 Georgia,serif;text-align:center"><p style="padding:24px">We could not find this invitation.<br>Please check the link with the family.</p></body></html>';

async function handleGET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const folder = slug === HOLDING_PAGE ? HOLDING_PAGE : invitationFolder(slug);
  const html = folder ? await readInvitation(folder) : null;
  if (!folder || html === null) return new NextResponse(NOT_FOUND, { status: 404, headers: HEADERS });
  // If the database cannot be reached, guests still get the invitation: one that is on must never go dark because of us.
  const off = folder !== HOLDING_PAGE && (await invitationSwitchService.isOff(slug).catch((err) => { console.error('[invitation] could not read the switch', err); return false; }));
  return new NextResponse(off ? await readInvitation(HOLDING_PAGE) : html, { headers: HEADERS });
}

// Record ownership: Shaadi Shopping's own invitations (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
