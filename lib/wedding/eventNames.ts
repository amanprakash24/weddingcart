// Whose event it is (19 Dec 2026). The person who enquired (often a parent or a relative) is the contact, not always the people the
// event is for — "Ravi enquired, the engagement is someone else's". So every screen, document and message names the event's own
// people (set on the event's People tab) first, and falls back to the enquiry person's name only until those are filled in.
// The name an invoice is billed to is separate again (invoice_bill_to, Money → Invoices billed to).

export type EventPeople = { brideName?: string | null; groomName?: string | null } | null | undefined;

/** The event's own people, "A & B" — null when none is filled in. */
export function eventPeopleNames(people: EventPeople): string | null {
  const names = [people?.brideName, people?.groomName].map((n) => n?.trim()).filter((n): n is string => !!n);
  return names.length ? names.join(' & ') : null;
}

/** The name an event is shown by: its own people, else whoever enquired, else the given fallback. */
export function eventDisplayName(people: EventPeople, enquiredBy: string | null | undefined, fallback: string): string;
export function eventDisplayName(people: EventPeople, enquiredBy: string | null | undefined, fallback?: null): string | null;
export function eventDisplayName(people: EventPeople, enquiredBy: string | null | undefined, fallback: string | null = null): string | null {
  return eventPeopleNames(people) ?? (enquiredBy?.trim() || fallback);
}

/** The words for the event's people, in the event's own terms. */
export function eventPeopleWords(eventType: string | null | undefined): { heading: string; first: string; second: string; secondOptional: boolean } {
  const kind = (eventType ?? 'wedding').trim().toLowerCase();
  if (kind === 'wedding' || kind === '') return { heading: 'Whose wedding is it?', first: 'Bride', second: 'Groom', secondOptional: false };
  if (kind === 'engagement') return { heading: 'Whose engagement is it?', first: 'Bride-to-be', second: 'Groom-to-be', secondOptional: false };
  if (kind === 'anniversary') return { heading: 'Whose anniversary is it?', first: 'Wife', second: 'Husband', secondOptional: false };
  if (kind === 'birthday') return { heading: 'Whose birthday is it?', first: 'Birthday person', second: 'Second person', secondOptional: true };
  if (kind === 'janeu') return { heading: 'Whose janeu is it?', first: 'Name', second: 'Second name', secondOptional: true };
  if (kind === 'griha_pravesh') return { heading: 'Whose griha pravesh is it?', first: 'Family name', second: 'Second name', secondOptional: true };
  if (kind === 'corporate') return { heading: 'Who is the event for?', first: 'Company or host', second: 'Second name', secondOptional: true };
  return { heading: 'Who is the event for?', first: 'Name', second: 'Second name', secondOptional: true };
}
