// A listing's web address, as the team types it in the admin (24 Dec 2026): "Imperial Garden Patna" → "imperial-garden-patna".
export const SLUG_MIN = 3;
export const SLUG_MAX = 80;

export function toSlug(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}

export type SlugCheck = { ok: true; slug: string } | { ok: false; error: string };

export function checkSlug(input: unknown): SlugCheck {
  if (typeof input !== 'string' || !input.trim()) return { ok: false, error: 'Type the new web address.' };
  const slug = toSlug(input);
  if (slug.length < SLUG_MIN) return { ok: false, error: `The web address needs at least ${SLUG_MIN} letters or numbers.` };
  return { ok: true, slug };
}
