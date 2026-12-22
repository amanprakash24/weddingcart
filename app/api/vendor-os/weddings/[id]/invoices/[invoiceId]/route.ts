import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { venueClientInvoiceService } from '@/services/venueClientInvoice.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/weddings/[id]/invoices/[invoiceId] — one invoice to the customer, ready to print, with the venue's letterhead.
// Needs view_financials.
async function handleGET(_req: NextRequest, { params }: { params: Promise<{ id: string; invoiceId: string }> }) {
  try {
    const { id, invoiceId } = await params;
    return NextResponse.json({ success: true, data: await venueClientInvoiceService.printable(id, invoiceId) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
