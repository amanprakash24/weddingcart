// Who comes with a guest (7 Dec 2026, founder: "make it easier — if he has two children or one child"): a count of adults and a
// count of children, instead of linking guests to each other. `accompanyingGuests` is the adults (before 7 Dec it was "people with
// them", so older counts read as adults); `childrenCount` is the children. Pure.
export const PARTY_MAX = 20; // per count, the same limit the forms and the server use

export type Party = { accompanyingGuests: number; childrenCount?: number | null };

/** Everyone on this invite: the guest, the adults with them and the children. */
export const partySize = (g: Party) => 1 + Math.max(0, g.accompanyingGuests || 0) + Math.max(0, g.childrenCount || 0);

/** "+1 adult, 2 children" — empty when the guest comes alone. */
export function partyWords(g: Party): string {
  const a = Math.max(0, g.accompanyingGuests || 0);
  const c = Math.max(0, g.childrenCount || 0);
  const parts = [a ? `${a} ${a === 1 ? 'adult' : 'adults'}` : null, c ? `${c} ${c === 1 ? 'child' : 'children'}` : null].filter(Boolean);
  return parts.length ? `+${parts.join(', ')}` : '';
}

/** A counter's next value, kept within 0..PARTY_MAX. */
export const stepCount = (n: number, by: 1 | -1) => Math.min(PARTY_MAX, Math.max(0, (Number.isFinite(n) ? n : 0) + by));
