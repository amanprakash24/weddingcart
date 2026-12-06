import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { platformScoped } from '@/lib/ownership/entry';

// Retired 4 Oct 2026 (MASTER-GAP-ANALYSIS §2.4.2): this changed the legacy `status`, a second state the CRM never saw. The CRM
// stage is now the only status — change it from the CRM (/api/crm/leads/[sourceType]/[id]/stage).
async function handlePUT() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ success: false, error: 'This screen was retired — change the status in Leads & Quotes (the CRM).' }, { status: 410 });
}

// Retired 6 Dec 2026: a lead is archived, never deleted. Use "Archive this lead" in Leads & Quotes (the CRM), which keeps its
// quotations, history and shared links (services/leadDeletion.service.ts). Nothing called this any more.
async function handleDELETE() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ success: false, error: 'A consultation is never deleted — archive it in Leads & Quotes (the CRM).' }, { status: 410 });
}

// Record ownership: this route works as Shaadi Shopping (lib/ownership/entry.ts).
export const PUT = platformScoped(handlePUT);
export const DELETE = platformScoped(handleDELETE);
