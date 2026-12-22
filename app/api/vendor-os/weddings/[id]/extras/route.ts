import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { venueExtrasService } from '@/services/venueExtras.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/weddings/[id]/extras — the extras billed (or waiting) on this event. Needs view_financials.
// POST — "Add to bill": { lines: [{ description, quantity, rate, gstPercent }], title?, weddingEventId?, clientAgreed,
// client?: { channel, givenBy } }. With the customer's agreement recorded the additional invoice is made at once; otherwise the customer
// is asked in My Wedding. Needs edit_financials (also checked in the service).
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  try {
    const { id } = await params;
    return NextResponse.json({ success: true, data: await venueExtrasService.list(id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

async function handlePOST(req: NextRequest, { params }: Ctx) {
  try {
    const { id } = await params;
    const body = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ success: true, data: await venueExtrasService.add(id, body) }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
export const POST = venueScoped(handlePOST, 'edit_financials');
