// A venue's or vendor's own Google Maps link (registration, the team's Vendors form, the vendor's reviewed edits), and the map
// the public page shows from it (9 Dec 2026). Only Google Maps addresses are accepted, so a page never links anywhere else.
// Pure: the forms, the API, the page and the tests share it.

type Result = { ok: true; value: string } | { ok: false; error: string };

export const MAP_LINK_HELP = 'Open Google Maps, find your place, tap Share and copy the link.';
const MAP_LINK_ERROR = 'Please paste a Google Maps link (from Share in Google Maps), or leave it empty.';

/** "" stays "" (no link); otherwise a trimmed https Google Maps address, or an error. */
export function checkMapLink(raw: unknown): Result {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false, error: MAP_LINK_ERROR };
  const value = raw.trim();
  if (!value) return { ok: true, value: '' };
  if (value.length > 500) return { ok: false, error: MAP_LINK_ERROR };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: MAP_LINK_ERROR };
  }
  if (url.protocol !== 'https:' || url.username || url.password) return { ok: false, error: MAP_LINK_ERROR };
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  const google = /^(www\.)?google\.[a-z.]{2,6}$/.test(host) && path.startsWith('/maps');
  const ok = google || host === 'maps.google.com' || host === 'maps.app.goo.gl' || (host === 'goo.gl' && path.startsWith('/maps'));
  return ok ? { ok: true, value: url.toString() } : { ok: false, error: MAP_LINK_ERROR };
}

/** The exact spot when the link carries it (a full Google Maps address does; a short share link does not). */
export function coordsFromMapLink(link: string | null | undefined): { lat: number; lng: number } | null {
  if (!link) return null;
  const pin = /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/.exec(link); // the place's own pin, when present
  const at = /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/.exec(link); // where the map was centred
  let query: RegExpExecArray | null = null;
  try {
    const u = new URL(link);
    const q = u.searchParams.get('q') ?? u.searchParams.get('query') ?? u.searchParams.get('ll') ?? '';
    query = /^\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/.exec(q);
  } catch {
    /* not a URL: no spot */
  }
  const m = pin ?? query ?? at;
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Google's keyless embedded map: the link's exact spot when it has one, else a search for the name and address. */
export function mapEmbedFrom(link: string | null | undefined, query: string): string {
  const spot = coordsFromMapLink(link);
  const q = spot ? `${spot.lat},${spot.lng}` : query;
  return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${spot ? 16 : 15}&output=embed`;
}
