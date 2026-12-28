import { NextRequest, NextResponse } from 'next/server';
import { leadService } from '@/services/lead.service';
import { requireAdmin } from '@/lib/adminAuth';
import type { Lead } from '@/generated/prisma/client';
import { platformScoped } from '@/lib/ownership/entry';
import { touchRowsFromRequest, touchesCreate } from '@/lib/attribution/server';

// Admin UI still expects an `_id` field (Prisma's is `id`). Shaping happens
// here at the route boundary, not in the repository/service.
function toResponseShape(lead: Lead) {
  return { ...lead, _id: lead.id };
}

async function handleGET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { data } = await leadService.list();
    return NextResponse.json({ success: true, data: data.map(toResponseShape) });
  } catch (err) {
    console.error('GET /api/leads failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to fetch leads' }, { status: 500 });
  }
}

async function handlePOST(req: NextRequest) {
  try {
    const { phone, whatsapp } = (await req.json().catch(() => null)) ?? {};
    if (typeof phone !== 'string' || phone.replace(/\D/g, '').length < 10) {
      return NextResponse.json({ success: false, error: 'Valid phone number required' }, { status: 400 });
    }
    // Where the visit came from (lib/attribution): 0–2 touches saved with the lead; never blocks it.
    await leadService.create({ phone, whatsapp: !!whatsapp, ...touchesCreate(await touchRowsFromRequest(req)) });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    console.error('POST /api/leads failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to save lead' }, { status: 500 });
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
