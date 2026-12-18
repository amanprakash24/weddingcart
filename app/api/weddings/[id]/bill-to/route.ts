import { NextRequest, NextResponse } from 'next/server';
import { moneyGuard } from '@/lib/auth/moneyGuard';
import { invoiceBillToService } from '@/services/invoiceBillTo.service';
import { handleApiError } from '@/lib/errors';
import { platformScoped } from '@/lib/ownership/entry';

// POST /api/weddings/[id]/bill-to — { name, phone?, email?, address?, gstin?, reason?, invoiceIds? } (16 Dec 2026). Who the wedding's
// invoices are billed to from now on, and optionally a correction of invoices already made (never an issued tax invoice). Kept as
// records, never edits. Full money access on the wedding.
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await moneyGuard({ wedding: id }, 'full');
  if (guard instanceof NextResponse) return guard;
  try {
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const result = await invoiceBillToService.save(id, body, guard.session.user.id ?? null);
    return NextResponse.json({ success: true, data: result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const POST = platformScoped(handlePOST);
