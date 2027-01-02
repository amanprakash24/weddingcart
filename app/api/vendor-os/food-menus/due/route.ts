import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { foodMenuService } from '@/services/foodMenu.service';
import { venueScoped } from '@/lib/ownership/venueEntry';

// GET /api/vendor-os/food-menus/due — a business: its own events whose food menu needs someone now (2 Jan 2027).
async function handleGET() {
  try {
    return NextResponse.json({ success: true, data: await foodMenuService.due() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}

export const GET = venueScoped(handleGET, 'weddings');
