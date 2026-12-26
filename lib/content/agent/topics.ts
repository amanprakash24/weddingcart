// What the drafting agent writes about (27 Dec 2026). One shared account set for both brands (founder, 27 Dec):
// Shaadi Shopping talks to couples and families; Vivah OS talks to venues, vendors and wedding businesses (and, through
// Client OS, to families). About 5 of every 7 days are Shaadi Shopping.

export type Brand = 'SHAADI_SHOPPING' | 'VIVAH_OS';
export type Theme = { id: string; brand: Brand; audience: string; pillar: string; idea: string };

export const THEMES: Theme[] = [
  // Shaadi Shopping: couples and families in Patna and Bihar
  { id: 'venue-questions', brand: 'SHAADI_SHOPPING', audience: 'Families booking a venue', pillar: 'Budget and venue guidance', idea: 'Questions to ask on a venue visit (capacity vs dining, what is included, power backup, parking, music timings, advance and cancellation)' },
  { id: 'lawn-or-hall', brand: 'SHAADI_SHOPPING', audience: 'Families choosing a venue type', pillar: 'Budget and venue guidance', idea: 'Lawn or banquet hall for a winter or summer wedding in Patna: what changes' },
  { id: 'budget-split', brand: 'SHAADI_SHOPPING', audience: 'Parents planning the budget', pillar: 'Wedding planning tips', idea: 'Where the wedding budget usually goes and the costs families forget (no figures, no prices)' },
  { id: 'haldi-checklist', brand: 'SHAADI_SHOPPING', audience: 'Families with a wedding this season', pillar: 'Wedding planning tips', idea: 'Things families forget before the haldi and mehndi' },
  { id: 'baraat-timing', brand: 'SHAADI_SHOPPING', audience: 'Groom side families', pillar: 'Educational content', idea: 'Keeping the baraat on time: band, ghodi, route, the point where it always gets late' },
  { id: 'guest-count', brand: 'SHAADI_SHOPPING', audience: 'Families making the guest list', pillar: 'Wedding planning tips', idea: 'How to estimate the real guest count (invited vs who comes vs who eats)' },
  { id: 'catering-plan', brand: 'SHAADI_SHOPPING', audience: 'Families finalising food', pillar: 'Educational content', idea: 'Planning food for a Bihari wedding: counters, timings, the tasting, last-batch guests' },
  { id: 'decor-trends', brand: 'SHAADI_SHOPPING', audience: 'Couples choosing decor', pillar: 'Wedding trends', idea: 'Stage and decor styles families are choosing this season and what to ask the decorator' },
  { id: 'photo-package', brand: 'SHAADI_SHOPPING', audience: 'Couples hiring a photographer', pillar: 'Educational content', idea: 'What a wedding photo and video package should include, and questions to ask before paying an advance' },
  { id: 'makeup-trial', brand: 'SHAADI_SHOPPING', audience: 'Brides', pillar: 'Wedding planning tips', idea: 'Bridal makeup trial: when to book it and what to check' },
  { id: 'myths', brand: 'SHAADI_SHOPPING', audience: 'Families planning their first wedding', pillar: 'Educational content', idea: 'Common wedding planning myths vs facts' },
  { id: 'timeline-90', brand: 'SHAADI_SHOPPING', audience: 'Families with a date fixed', pillar: 'Wedding planning tips', idea: 'A simple 90-day countdown: what to lock first, what can wait' },
  { id: 'family-story', brand: 'SHAADI_SHOPPING', audience: 'Families and couples', pillar: 'Emotional storytelling', idea: 'A short, warm, clearly fictional-or-general moment from a wedding day (the bidaai, the first dance, a grandparent) that ends with planning help' },
  { id: 'plan-with-us', brand: 'SHAADI_SHOPPING', audience: 'Families short on time', pillar: 'Direct lead generation', idea: 'Tell us your date, guest count and budget; we shortlist and plan around your guests' },
  { id: 'events-too', brand: 'SHAADI_SHOPPING', audience: 'Anyone planning an event', pillar: 'Brand awareness', idea: 'Not only weddings: engagements, receptions, birthdays and family functions planned the same way' },
  // Vivah OS: venues, vendors, wedding businesses (and Client OS for families)
  { id: 'vos-missed-enquiry', brand: 'VIVAH_OS', audience: 'Venue owners', pillar: 'Vivah OS product education', idea: 'Every missed WhatsApp enquiry is a lost date: keep enquiries, quotes and payments in one place (Venue OS)' },
  { id: 'vos-double-booking', brand: 'VIVAH_OS', audience: 'Venue owners and managers', pillar: 'Vivah OS product education', idea: 'Avoiding double bookings: one calendar for halls and shifts, held dates that expire' },
  { id: 'vos-vendor-payments', brand: 'VIVAH_OS', audience: 'Photographers, decorators, caterers', pillar: 'Vivah OS product education', idea: 'Vendor OS: work orders, what you are owed and when, without chasing on WhatsApp' },
  { id: 'vos-client-os', brand: 'VIVAH_OS', audience: 'Families booking through a venue', pillar: 'Vivah OS product education', idea: 'Client OS: one wedding link for the family with the plan, guests, payments and to-dos' },
  { id: 'vos-partner', brand: 'VIVAH_OS', audience: 'Wedding businesses in Patna', pillar: 'Venue and vendor partnership', idea: 'Partner with Shaadi Shopping: get enquiries and run them on Vivah OS' },
  { id: 'vos-team', brand: 'VIVAH_OS', audience: 'Venue owners with staff', pillar: 'Behind-the-scenes', idea: 'Giving your team the work for each event without sharing the money details' },
];

/** Monday..Sunday: Wednesday and Saturday are Vivah OS days. */
export function brandFor(day: Date): Brand {
  const dow = new Date(day.getTime() + 5.5 * 3600_000).getUTCDay(); // India
  return dow === 3 || dow === 6 ? 'VIVAH_OS' : 'SHAADI_SHOPPING';
}

/** The next theme for the brand, skipping the ones used most recently. */
export function pickTheme(brand: Brand, recentThemeIds: string[], seed: number): Theme {
  const all = THEMES.filter((t) => t.brand === brand);
  const fresh = all.filter((t) => !recentThemeIds.slice(0, Math.min(recentThemeIds.length, all.length - 1)).includes(t.id));
  const pool = fresh.length ? fresh : all;
  return pool[Math.abs(seed) % pool.length];
}
