import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';

// The Areas screen is for Shaadi Shopping's team: the same people who edit listings on the Vendors page.
export async function teamOnly(): Promise<NextResponse | null> {
  return (await requireAdmin()) ? null : NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
}
