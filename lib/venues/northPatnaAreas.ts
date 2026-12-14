
// Boring Road, Rajeev Nagar and Patliputra Colony sit next to each other in north-west Patna, a few minutes apart.
// A family searching one of them will travel to the others, so each of the three pages lists the published venues of
// all three, its own area first (14 Dec 2026). Only real listings whose area is set to one of them are shown.
export const NORTH_PATNA_AREAS = ['Boring Road', 'Rajeev Nagar', 'Patliputra Colony'] as const;
export type NorthPatnaArea = (typeof NORTH_PATNA_AREAS)[number];

/** Each listing labelled with its own area; the page's own area first, then the others in list order. */
export function orderNearby<T extends { area: string | null }>(rows: T[], own: NorthPatnaArea): T[] {
  const rank = (a: string | null) => (a === own ? 0 : 1 + NORTH_PATNA_AREAS.indexOf((a ?? '') as NorthPatnaArea));
  return [...rows].sort((x, y) => rank(x.area) - rank(y.area));
}

