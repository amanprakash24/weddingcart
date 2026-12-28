// Reads the `ss_src` cookie on a public enquiry route and turns it into 0–2 EnquiryTouch rows for the record being created (Phase 1a,
// 28 Dec 2026). Never throws: any problem means no touch, and the enquiry is saved exactly as before.
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { channelFor, COOKIE_NAME, parseCookie, RULE_VERSION, type Touch } from './touch';

export interface TouchRow {
  kind: 'FIRST' | 'LAST_NON_DIRECT';
  channel: ReturnType<typeof channelFor>;
  ruleVersion: number;
  landingPath: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  hasGclid: boolean;
  referrerHost: string | null;
  partnerCode: string | null;
  growthPartnerId: string | null;
  touchedAt: Date;
}

export type FindApprovedPartner = (code: string) => Promise<{ id: string } | null>;

// Only an APPROVED partner's code counts. Looking it up gives the touch a link to the partner and nothing else: no referral, no
// verification, no commission right (those still come only from a referral staff verify by hand).
const findApprovedPartner: FindApprovedPartner = (code) =>
  prisma.growthPartner.findFirst({ where: { code, status: 'APPROVED' }, select: { id: true } });

function row(kind: TouchRow['kind'], t: Touch, partner: { id: string } | null): TouchRow {
  return {
    kind,
    channel: channelFor(t, !!partner),
    ruleVersion: RULE_VERSION,
    landingPath: t.p ?? null,
    utmSource: t.s ?? null,
    utmMedium: t.m ?? null,
    utmCampaign: t.c ?? null,
    utmContent: t.n ?? null,
    hasGclid: t.g === 1,
    referrerHost: t.r ?? null,
    // A code no approved partner holds is not kept at all.
    partnerCode: partner ? (t.gp ?? null) : null,
    growthPartnerId: partner?.id ?? null,
    touchedAt: new Date(t.t),
  };
}

export async function touchRowsFromCookie(
  raw: string | undefined,
  now = Date.now(),
  findPartner: FindApprovedPartner = findApprovedPartner
): Promise<TouchRow[]> {
  try {
    const cookie = parseCookie(raw, now);
    if (!cookie) return [];
    // A failed lookup costs only the partner link, never the touches.
    const lookup = async (t: Touch | null) => (t?.gp ? findPartner(t.gp).catch(() => null) : null);
    const [ftPartner, ltPartner] = await Promise.all([lookup(cookie.ft), lookup(cookie.lt)]);
    const rows = [row('FIRST', cookie.ft, ftPartner)];
    // A "last non-direct" touch that is Direct once checked (its only mark was a code no approved partner holds) is not one.
    const last = cookie.lt ? row('LAST_NON_DIRECT', cookie.lt, ltPartner) : null;
    if (last && last.channel !== 'DIRECT') rows.push(last);
    return rows;
  } catch (err) {
    console.error('enquiry source: cookie not used', err);
    return [];
  }
}

export async function touchRowsFromRequest(req: NextRequest): Promise<TouchRow[]> {
  return touchRowsFromCookie(req.cookies.get(COOKIE_NAME)?.value);
}

// The nested create for a Lead, Consultation or Enquiry, or nothing when there is no touch.
export function touchesCreate(rows: TouchRow[]) {
  return rows.length ? { touches: { create: rows } } : {};
}
