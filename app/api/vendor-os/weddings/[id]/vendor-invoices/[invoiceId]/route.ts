import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { vendorInvoiceService } from '@/services/vendorInvoice.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/weddings/[id]/vendor-invoices/[invoiceId] — a vendor's invoice to this venue for a job of its event: the agreed
// amount, each Deduction / Extra with its note, GST, payments and the balance. Needs view_financials.
type Ctx = { params: Promise<{ id: string; invoiceId: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  try {
    const { id, invoiceId } = await params;
    return NextResponse.json({ success: true, data: await vendorInvoiceService.forBooker(id, invoiceId) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'view_financials');
