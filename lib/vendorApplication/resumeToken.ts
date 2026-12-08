import { createHmac, timingSafeEqual } from 'node:crypto';

// The vendor's own link after "Request info" (vendor registration plan, PR 7, decisions 5 and 6): signed, valid for 14 days, and
// tied to that one request. It carries the application, the history row of the request and when it ends; the server signs it
// with its secret. The service then also requires the application to still be "Info requested" by that same request — so a link
// stops working once the vendor resubmits, or when the team moves the application on or asks again (the newest link wins).

export const RESUME_DAYS = 14;
const DAY = 86_400_000;

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');

function secret(): string {
  const s = process.env.VENDOR_RESUME_SECRET || process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!s) throw new Error('No signing secret for vendor links (NEXTAUTH_SECRET).');
  return s;
}

const sign = (payload: string) => createHmac('sha256', secret()).update(`vendor-resume:${payload}`).digest();

export function resumeToken(applicationId: string, eventId: string, requestedAt: Date): string {
  const payload = `${applicationId}.${eventId}.${requestedAt.getTime() + RESUME_DAYS * DAY}`;
  return `${b64(payload)}.${b64(sign(payload))}`;
}

export const resumePath = (token: string) => `/vendor-registration/resume/${token}`;
export const resumeExpiry = (requestedAt: Date) => new Date(requestedAt.getTime() + RESUME_DAYS * DAY);

export function readResumeToken(token: string, now: Date = new Date()): { applicationId: string; eventId: string; expiresAt: Date } | null {
  if (typeof token !== 'string' || token.length > 400) return null;
  const [p, s] = token.split('.');
  if (!p || !s) return null;
  let payload: string;
  try {
    payload = Buffer.from(p, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const given = Buffer.from(s, 'base64url');
  const want = sign(payload);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  const [applicationId, eventId, exp] = payload.split('.');
  const expiresAt = new Date(Number(exp));
  if (!applicationId || !eventId || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) return null;
  return { applicationId, eventId, expiresAt };
}
