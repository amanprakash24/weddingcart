import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { handleApiError } from '@/lib/errors';
import { readJsonBody } from '@/lib/readJsonBody';
import { platformScoped } from '@/lib/ownership/entry';
import { vendorQuotationService } from '@/services/vendorQuotation.service';

// Vendor quotations on a wedding (PR B part 2): GET every vendor with a live service and their quotation; POST { vendorId } starts
// (or opens) one. Vendor rates are vendor money: the coordinator and the founder only.
type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const guard = await moneyGuard({ wedding: id }, 'full');
  if (guard instanceof NextResponse) return guard;
  try {
    return NextResponse.json({ success: true, data: await vendorQuotationService.listForWedding(id) });
  } catch (err) {
    return handleApiError(err);
  }
}

const startSchema = z.object({ vendorId: z.string().trim().min(1, 'Choose the vendor') });

async function handlePOST(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const guard = await moneyGuard({ wedding: id }, 'full');
  if (guard instanceof NextResponse) return guard;
  try {
    const { vendorId } = startSchema.parse(await readJsonBody(req));
    return NextResponse.json({ success: true, data: await vendorQuotationService.startForWedding(id, vendorId, guard.session.user.id ?? null) });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
export const POST = platformScoped(handlePOST);
