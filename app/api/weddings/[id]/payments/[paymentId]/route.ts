import { NextRequest } from 'next/server';
import { handleEdit } from '@/lib/payments/correctionRoutes';
import { platformScoped } from '@/lib/ownership/entry';

// PATCH /api/weddings/[id]/payments/[paymentId] — { reference?, paidAt?, reason? }. Corrects the UTR / reference or the date of a payment
// recorded on this wedding. Never the amount (reverse and record again). Founder only (services/paymentCorrection.service.ts).
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const { id, paymentId } = await params;
  return handleEdit(req, { wedding: id }, { weddingId: id }, paymentId);
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PATCH = platformScoped(handlePATCH);
