// An old web address of a listing forwards permanently to its current page (24 Dec 2026, services/vendorSlug.service.ts).
// Called only after the page found no listing at the address. Unpublished listings are not forwarded (their page is a 404 anyway).
import { permanentRedirect } from 'next/navigation';
import { vendorSlugService } from '@/services/vendorSlug.service';
import { listingPath } from '@/lib/listing/href';

export async function forwardOldAddress(slug: string, page: 'listing' | 'portfolio'): Promise<void> {
  const current = await vendorSlugService.resolveOld(slug);
  if (!current || !current.published) return;
  permanentRedirect(page === 'portfolio' ? `/portfolio/${current.slug}` : listingPath({ slug: current.slug, category: current.category }));
}
