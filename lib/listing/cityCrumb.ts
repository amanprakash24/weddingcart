import { BIHAR_CITIES } from '@/data/biharCities';
import { OTHER_CITIES } from '@/data/otherCities';

// The middle breadcrumb on a venue page: that venue's own city venue list, when the city has a real list page
// (Patna, the Bihar cities, and since 1 Jan 2027 the other cities: a published venue is itself what opens its city's page).
// A city without a page gets no middle crumb.
export function venueCityCrumb(city: string): { label: string; href: string } | null {
  const slug = city.trim().toLowerCase().replace(/\s+/g, '-');
  const name = slug === 'patna' ? 'Patna' : (BIHAR_CITIES[slug] ?? OTHER_CITIES[slug])?.name;
  return name ? { label: `Venues in ${name}`, href: `/cities/${slug}/venue` } : null;
}
