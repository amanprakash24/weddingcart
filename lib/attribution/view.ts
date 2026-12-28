// What the CRM shows about where an enquiry came from (Phase 1a). Pure, and safe for the browser.
export type ChannelName = 'PARTNER' | 'CAMPAIGN' | 'SOCIAL' | 'ORGANIC_SEARCH' | 'REFERRAL' | 'DIRECT';

export const CHANNEL_LABELS: Record<ChannelName, string> = {
  PARTNER: 'Partner link',
  CAMPAIGN: 'Campaign',
  SOCIAL: 'Social media',
  ORGANIC_SEARCH: 'Search (not paid)',
  REFERRAL: 'Another website',
  DIRECT: 'Direct',
};

export interface TouchView {
  channel: ChannelName;
  label: string;
  // e.g. "instagram · diwali_offer · from instagram.com"
  detail: string | null;
  landingPath: string | null;
  // A partner code that was on the link. Seen only: never a verified referral, never a commission right.
  partnerCode: string | null;
  touchedAt: string;
}

export interface SourceView {
  last: TouchView | null; // last non-direct touch: what brought this enquiry
  first: TouchView | null; // first touch: how this family first found us
}

interface TouchLike {
  kind: 'FIRST' | 'LAST_NON_DIRECT';
  channel: ChannelName;
  landingPath: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  hasGclid: boolean;
  referrerHost: string | null;
  partnerCode: string | null;
  touchedAt: Date | string;
}

function view(t: TouchLike): TouchView {
  const bits = [t.utmSource, t.utmCampaign, t.utmContent, t.hasGclid ? 'Google Ads click' : null, t.referrerHost ? `from ${t.referrerHost}` : null].filter(Boolean);
  return {
    channel: t.channel,
    label: CHANNEL_LABELS[t.channel],
    detail: bits.length ? bits.join(' · ') : null,
    landingPath: t.landingPath,
    partnerCode: t.partnerCode,
    touchedAt: new Date(t.touchedAt).toISOString(),
  };
}

export function toSourceView(touches: TouchLike[]): SourceView {
  const first = touches.find((t) => t.kind === 'FIRST');
  const last = touches.find((t) => t.kind === 'LAST_NON_DIRECT');
  return { first: first ? view(first) : null, last: last ? view(last) : null };
}
