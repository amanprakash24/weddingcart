import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { venueClientInvoiceService } from '@/services/venueClientInvoice.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// POST /api/vendor-os/weddings/[id]/invoices/[invoiceId]/payments — { amount, method, reference?, paidOn? }: money received for an
// extra, against its own additional invoice; never more than is due. Needs edit_financials (also checked in the service).
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  try {
    const { id, invoiceId } = await params;
    const b = ((await readJsonBody(req)) ?? {}) as Record<string, unknown>;
    return NextResponse.json({ success: true, data: await venueClientInvoiceService.recordPayment(id, invoiceId, b) }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export const POST = venueScoped(handlePOST, 'edit_financials');
