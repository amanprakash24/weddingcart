import { timingSafeEqual } from 'crypto';
import type { NextRequest } from 'next/server';

// Scheduled runs (Vercel Cron, or the GitHub schedule) send "Authorization: Bearer <CRON_SECRET>". Without a
// CRON_SECRET of 16+ characters on the server every call is refused.
export function cronAuthorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(req.headers.get('authorization') ?? '');
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
