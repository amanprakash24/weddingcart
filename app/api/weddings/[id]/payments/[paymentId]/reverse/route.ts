import { NextRequest } from 'next/server';
import { handleReverse } from '@/lib/payments/correctionRoutes';
import { platformScoped } from '@/lib/ownership/entry';

// POST /api/weddings/[id]/payments/[paymentId]/reverse — { reason }. A payment recorded on this wedding by mistake is reversed (never
// deleted): it stops counting as received, its invoice and the agreement follow. Founder only (services/paymentCorrection.service.ts).
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  const { id, paymentId } = await params;
  return handleReverse(req, { wedding: id }, { weddingId: id }, paymentId);
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
