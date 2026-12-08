// A registration's per-category answers (vendor registration plan, PR 4 onwards): one block per chosen category, kept on the
// application as JSON until approval copies it onto the listing's category rows. Pure, shared by the API, the service and tests.
//
// - Blocks are keyed by category id; a block for a category the registration did not choose is refused.
// - Every chosen category needs its price (the form asks for each one). An application sent without any blocks at all (an
//   older copy of the form still open in a browser) is accepted as before, with no per-category prices.
// - Version 1 = pricing + packages (PR 4); version 2 adds the Venues block's property, spaces, rooms and same-day capacity (PR 5).

import { checkPackages, checkPricing, type CategoryPackage, type PackageInput, type Pricing, type PricingInput } from './pricing';
import { checkVenue, type Venue, type VenueInput } from '@/lib/venue/property';
import { checkAnswers, type Answers } from './questions';

// 1 = pricing + packages (PR 4); 2 = the Venues block also carries property, spaces, rooms and same-day capacity (PR 5);
// 3 = every block may carry its category's answers (PR 6).
export const BLOCK_VERSION = 3;
export const VENUE_SLUG = 'venue';

export interface CategoryBlock {
  version: number;
  pricing: Pricing;
  packages: CategoryPackage[];
  venue?: Venue; // the Venues category only
  answers?: Answers | null; // the category's question section (PR 6); missing answers are shown to the team, never filled in
}

export type CategoryBlocks = Record<string, CategoryBlock>;

export interface BlockInput {
  pricing?: PricingInput | null;
  packages?: PackageInput[] | null;
  venue?: VenueInput | null;
  answers?: unknown;
}

type Cat = { id: string; slug: string; name: string };

export function checkCategoryBlocks(
  input: Record<string, BlockInput | null | undefined> | null | undefined,
  chosen: readonly Cat[],
  isOwnImage: (url: string) => boolean,
): { ok: true; value: CategoryBlocks | null } | { ok: false; error: string } {
  if (!input || Object.keys(input).length === 0) return { ok: true, value: null };
  const byId = new Map(chosen.map((c) => [c.id, c]));
  const stray = Object.keys(input).find((id) => !byId.has(id));
  if (stray) return { ok: false, error: 'Prices were sent for a category you did not choose. Please check your categories.' };
  const out: CategoryBlocks = {};
  for (const cat of chosen) {
    const block = input[cat.id];
    if (!block?.pricing) return { ok: false, error: `Please add your price for ${cat.name}.` };
    const pricing = checkPricing(cat.slug, cat.name, block.pricing);
    if (!pricing.ok) return pricing;
    const packages = checkPackages(cat.slug, cat.name, block.packages ?? [], isOwnImage);
    if (!packages.ok) return packages;
    // The Venues block also needs the property, at least one space, and any rooms (PR 5).
    let venue: Venue | undefined;
    if (cat.slug === VENUE_SLUG) {
      const v = checkVenue(block.venue, isOwnImage);
      if (!v.ok) return v;
      venue = v.value;
    }
    const answers = checkAnswers(cat.slug, cat.name, block.answers);
    if (!answers.ok) return answers;
    out[cat.id] = { version: BLOCK_VERSION, pricing: pricing.value, packages: packages.value, ...(venue && { venue }), ...(answers.value && { answers: answers.value }) };
  }
  return { ok: true, value: out };
}

// The block stored for one category, or null (an older application, or a category added by the team without one).
export function blockFor(blocks: unknown, categoryId: string): CategoryBlock | null {
  if (!blocks || typeof blocks !== 'object') return null;
  const b = (blocks as Record<string, unknown>)[categoryId];
  if (!b || typeof b !== 'object' || !('pricing' in b)) return null;
  return b as CategoryBlock;
}

// After the team changes a registration's categories: blocks of categories no longer chosen are dropped; the rest are kept.
export function keepBlocks(blocks: unknown, categoryIds: readonly string[]): CategoryBlocks | null {
  if (!blocks || typeof blocks !== 'object') return null;
  const out: CategoryBlocks = {};
  for (const id of categoryIds) {
    const b = blockFor(blocks, id);
    if (b) out[id] = b;
  }
  return Object.keys(out).length ? out : null;
}

// Every space photo in the blocks: they are reviewed one by one with the registration's other photos (PR 2), and only approved
// ones reach a hall.
export function spacePhotos(blocks: CategoryBlocks | null): string[] {
  return [...new Set(Object.values(blocks ?? {}).flatMap((b) => b.venue?.spaces.flatMap((s) => s.photos) ?? []))];
}
