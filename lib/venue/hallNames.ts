// The name a reserved date was booked under (vendor registration plan, PR 5b, decision 9). Pure.
//
// A hall's names come from the database's own history (venue_space_names, written by a trigger on every rename). A slot's name is
// the latest name from on or before the moment that hall-date-shift was first reserved (the slot's creation time). Screens show
// "Grand Hall (booked as Royal Hall)" when the two differ, and the plain name when they match.

export interface NameRow { spaceId: string; name: string; validFrom: Date }

export function nameAt(history: readonly NameRow[], spaceId: string, at: Date): string | null {
  let best: NameRow | null = null;
  for (const r of history) {
    if (r.spaceId !== spaceId || r.validFrom.getTime() > at.getTime()) continue;
    if (!best || r.validFrom.getTime() >= best.validFrom.getTime()) best = r;
  }
  return best?.name ?? null;
}

// The name it was booked under, only when it differs from the hall's name now; null otherwise.
export function bookedAs(history: readonly NameRow[], spaceId: string, at: Date, current: string | null | undefined): string | null {
  const then = nameAt(history, spaceId, at);
  return then && current && then !== current ? then : null;
}

export const hallLabel = (current: string, booked: string | null | undefined) => (booked && booked !== current ? `${current} (booked as ${booked})` : current);
