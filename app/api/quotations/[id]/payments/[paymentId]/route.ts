import { NextRequest } from 'next/server';
import { handleEdit } from '@/lib/payments/correctionRoutes';
import { platformScoped } from '@/lib/ownership/entry';

// PATCH /api/quotations/[id]/payments/[paymentId] — { reference?, paidAt?, reason? }. The same correction as on a wedding, for a payment
// recorded against an accepted quotation. Founder only (services/paymentCorrection.service.ts).
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const { id, paymentId } = await params;
  return handleEdit(req, { quotation: id }, { quotationId: id }, paymentId);
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PATCH = platformScoped(handlePATCH);
