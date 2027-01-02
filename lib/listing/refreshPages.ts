import { revalidatePath } from 'next/cache';

// The public pages that show listings are kept ready for an hour (ISR). Whenever a listing changes they are all marked stale, so the
// next visit shows the change. Best effort: the change is already saved, and a cache problem must never turn it into an error.
export const LISTING_PAGES = ['/cities/[city]/[category]', '/cities/[city]', '/categories/[slug]', '/venues/[slug]', '/vendors/[id]', '/vendors', '/'] as const;

export function refreshListingPages(): void {
  for (const path of LISTING_PAGES) {
    try {
      revalidatePath(path, 'page');
    } catch (err) {
      console.error(`revalidatePath(${path}) failed:`, err);
    }
  }
}
