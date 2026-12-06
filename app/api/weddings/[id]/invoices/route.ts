import { NextResponse } from 'next/server';
import { platformScoped } from '@/lib/ownership/entry';

// POST /api/weddings/[id]/invoices — retired (PR #288, 6 Dec 2026). A wedding's invoices come from its agreement (advance / balance:
// ./balance) or from a change request every required party approved (../change-requests). Nobody types a wedding invoice by hand.
async function handlePOST() {
  return NextResponse.json(
    { success: false, error: 'Invoices are no longer typed by hand. Add the extra or change under Money → Extras & changes; its invoice is made once everyone has approved.' },
    { status: 410 }
  );
}

export const POST = platformScoped(handlePOST);
