import { NextRequest, NextResponse } from 'next/server';
import { handleApiError } from '@/lib/errors';
import { areaService } from '@/services/area.service';
import { platformScoped } from '@/lib/ownership/entry';

// GET /api/areas?city=Patna — the area picker's list for one city (10 Dec 2026): approved areas only, with their other spellings
// so the picker finds "Rukunpura" too. Public: registration uses it before anyone signs in. Names only, nothing about listings.
async function handleGET(req: NextRequest) {
  try {
    const city = (req.nextUrl.searchParams.get('city') ?? '').slice(0, 60);
    const areas = await areaService.pickable(city);
    return NextResponse.json({ success: true, data: areas }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } });
  } catch (err) {
    return handleApiError(err);
  }
}

// The public website is Shaadi Shopping's (lib/ownership/entry.ts).
export const GET = platformScoped(handleGET);
