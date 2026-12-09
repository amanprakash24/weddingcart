import { BIHAR_CITIES } from '@/data/biharCities';

// The middle breadcrumb on a venue page: that venue's own city venue list, when the city has a real list page
// (Patna and the Bihar cities). Any other city's page redirects to Patna (next.config.ts), so those venues get no
// middle crumb — a Jaipur venue never says "Venues in Patna" (9 Dec 2026).
export function venueCityCrumb(city: string): { label: string; href: string } | null {
  const slug = city.trim().toLowerCase().replace(/\s+/g, '-');
  const name = slug === 'patna' ? 'Patna' : BIHAR_CITIES[slug]?.name;
  return name ? { label: `Venues in ${name}`, href: `/cities/${slug}/venue` } : null;
}
