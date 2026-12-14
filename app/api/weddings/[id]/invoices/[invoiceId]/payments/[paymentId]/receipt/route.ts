import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { invoiceRepository } from '@/repositories/invoice.repository';
import { weddingRepository } from '@/repositories/wedding.repository';
import { NotFoundError, handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';

// Structured receipt data only — no PDF rendering. No document-generation
// library exists in this codebase yet, and nothing needs a rendered file
// until Sprint 7.5's customer-facing portal picks this endpoint up.
async function handleGET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; invoiceId: string; paymentId: string }> }
) {
  const { id, invoiceId, paymentId } = await params;
  const guard = await moneyGuard({ wedding: id }, 'read');
  if (guard instanceof NextResponse) return guard;

  try {
    const invoice = await invoiceRepository.findById(invoiceId);
    if (!invoice || invoice.weddingId !== id) {
      throw new NotFoundError('Invoice', invoiceId);
    }

    // A reversed payment (recorded by mistake) has no receipt: the money never arrived.
    const payment = invoice.payments.find((p) => p.id === paymentId && p.status === 'SUCCESS');
    if (!payment) {
      throw new NotFoundError('Payment', paymentId);
    }

    const wedding = await weddingRepository.findById(id);

    return NextResponse.json({
      success: true,
      data: {
        receiptNumber: `RCPT-${payment.id.slice(0, 8).toUpperCase()}`,
        invoiceNumber: invoice.invoiceNumber,
        clientName: invoice.clientName,
        amount: payment.amount,
        method: payment.method,
        paidAt: payment.paidAt,
        razorpayPaymentId: payment.razorpayPaymentId,
        weddingNumber: wedding?.weddingNumber ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
