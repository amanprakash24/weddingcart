import { checkMapLink, coordsFromMapLink } from './mapLink';

/**
 * Structured-data fields from a venue's own Google Maps link: `hasMap` (its Google Maps place, i.e. its Google Business
 * Profile) and, when the link carries the pin, `geo`. Lets Google tie the venue page to that business. Nothing when there
 * is no valid link — never a search link made up from the address.
 */
export function venueMapSchema(mapLink: string | null | undefined): { hasMap?: string; geo?: { '@type': 'GeoCoordinates'; latitude: number; longitude: number } } {
  const checked = checkMapLink(mapLink);
  if (!checked.ok || !checked.value) return {};
  const spot = coordsFromMapLink(checked.value);
  return { hasMap: checked.value, ...(spot ? { geo: { '@type': 'GeoCoordinates', latitude: spot.lat, longitude: spot.lng } } : {}) };
}
