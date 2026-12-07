import { NextRequest } from 'next/server';
import { handleReverse } from '@/lib/payments/correctionRoutes';
import { platformScoped } from '@/lib/ownership/entry';

// POST /api/quotations/[id]/payments/[paymentId]/reverse — { reason }. The same reversal as on a wedding, for a payment recorded against
// an accepted quotation before (or after) its wedding exists. Founder only (services/paymentCorrection.service.ts).
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const { id, paymentId } = await params;
  return handleReverse(req, { quotation: id }, { quotationId: id }, paymentId);
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
