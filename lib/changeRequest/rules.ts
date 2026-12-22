// Extras and changes after booking (Master instruction §13, decisions D2 + D5, PR #288, 6 Dec 2026). Pure.
//
//   request (extra service / more guests / upgrade / other) → staff price it and say whether it touches the venue → the parties it
//   needs are frozen on it → Shaadi Shopping and the venue confirm → the client approves the change and the amount → only then a
//   separate ADDITIONAL invoice, linked to the wedding and to the change request (which names the accepted agreement).
//
// Who must approve (D5): the client always; Shaadi Shopping when it manages the wedding (its own weddings); the venue only when the
// request touches the venue's spaces, rooms, food, facilities or commitments. Nobody else is ever asked, and no approval is recorded
// that was not given.

export const CHANGE_TYPES = [
  { id: 'EXTRA_SERVICE', label: 'Extra service', hint: 'Something not in the accepted agreement' },
  { id: 'MORE_GUESTS', label: 'More guests', hint: 'More guests / plates on a service already agreed' },
  { id: 'UPGRADE', label: 'Upgrade', hint: 'A better version of a service already agreed' },
  { id: 'OTHER', label: 'Other change', hint: 'Anything else that changes the price' },
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number]['id'];

export const PARTY_LABELS = { SHAADI_SHOPPING: 'Shaadi Shopping', VENUE: 'Venue', CLIENT: 'Client' } as const;
export type Party = keyof typeof PARTY_LABELS;

// How an approval given outside the app reached us. IN_APP = the party pressed the button themselves.
export const RECORDED_CHANNELS = [
  { id: 'PHONE', label: 'On a call' },
  { id: 'WHATSAPP', label: 'On WhatsApp' },
  { id: 'IN_PERSON', label: 'In person' },
  { id: 'EMAIL', label: 'By email' },
] as const;
export type RecordedChannel = (typeof RECORDED_CHANNELS)[number]['id'];
export type Channel = RecordedChannel | 'IN_APP';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export interface RequiredParties {
  needsShaadiShopping: boolean;
  needsVenue: boolean;
  needsClient: true;
}

/** The role a staff member records a decision in, kept with it: FOUNDER, or their team role(s) (SALES, OPERATIONS…). Never COUPLE. */
export function staffRole(roles: readonly string[] | null | undefined, founder: boolean): string {
  if (founder) return 'FOUNDER';
  const named = [...new Set((roles ?? []).filter((r) => r && r !== 'CUSTOMER' && r !== 'VENDOR'))].sort();
  return named.length > 0 ? named.join('+') : 'STAFF';
}

export function requiredParties(input: { managedByShaadiShopping: boolean; affectsVenue: boolean }): RequiredParties {
  return { needsShaadiShopping: input.managedByShaadiShopping, needsVenue: input.affectsVenue, needsClient: true };
}

export const partiesOf = (r: { needsShaadiShopping: boolean; needsVenue: boolean; needsClient: boolean }): Party[] => [
  ...(r.needsShaadiShopping ? (['SHAADI_SHOPPING'] as const) : []),
  ...(r.needsVenue ? (['VENUE'] as const) : []),
  ...(r.needsClient ? (['CLIENT'] as const) : []),
];

// ── Asking ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface AskInput {
  type: ChangeType;
  title: string;
  description: string | null;
  agreementLine: string | null;
  weddingEventId: string | null;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function checkAsk(raw: Record<string, unknown>, agreementLines: string[], opts: { byClient: boolean }): Result<AskInput> {
  const type = (opts.byClient ? 'OTHER' : raw.type) as ChangeType;
  if (!CHANGE_TYPES.some((t) => t.id === type)) return fail('Choose what kind of change it is');
  const title = text(raw.title, 140);
  if (title.length < 3) return fail(opts.byClient ? 'Say what you would like to add or change' : 'Give the change a short name');
  const description = text(raw.description, 2000) || null;
  let agreementLine: string | null = null;
  if (type === 'MORE_GUESTS' || type === 'UPGRADE') {
    const wanted = norm(text(raw.agreementLine, 300));
    agreementLine = agreementLines.find((l) => norm(l) === wanted) ?? null;
    if (!agreementLine) return fail('Choose the agreed service this changes');
  }
  const weddingEventId = typeof raw.weddingEventId === 'string' && raw.weddingEventId ? raw.weddingEventId : null;
  return { ok: true, value: { type, title, description, agreementLine, weddingEventId } };
}

// ── Pricing ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// GST % per line is typed by hand, blank = no GST (product decision 6 Oct 2026). Rupees, whole numbers.
export interface PricedLine {
  description: string;
  quantity: number;
  rate: number;
  gstPercent: number;
  amount: number; // quantity × rate
  gstAmount: number;
}
export interface Priced {
  lines: PricedLine[];
  subtotal: number;
  gstAmount: number;
  total: number;
}

export function priceLines(raw: unknown): Result<Priced> {
  if (!Array.isArray(raw) || raw.length === 0) return fail('Add at least one line with its price');
  if (raw.length > 30) return fail('At most 30 lines');
  const lines: PricedLine[] = [];
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const description = text(o.description, 200);
    const quantity = Number(o.quantity ?? 1);
    const rate = Number(o.rate);
    const gstPercent = o.gstPercent === '' || o.gstPercent === null || o.gstPercent === undefined ? 0 : Number(o.gstPercent);
    if (description.length < 2) return fail(`Line ${i + 1}: say what it is`);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return fail(`Line ${i + 1}: quantity must be a whole number from 1`);
    if (!Number.isInteger(rate) || rate < 1 || rate > 100_000_000) return fail(`Line ${i + 1}: the rate must be whole rupees above 0`);
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) return fail(`Line ${i + 1}: GST % must be between 0 and 28`);
    const amount = quantity * rate;
    lines.push({ description, quantity, rate, gstPercent, amount, gstAmount: Math.round((amount * gstPercent) / 100) });
  }
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const gstAmount = lines.reduce((s, l) => s + l.gstAmount, 0);
  return { ok: true, value: { lines, subtotal, gstAmount, total: subtotal + gstAmount } };
}

// ── No billing twice ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// An extra service may not repeat a service the accepted agreement already has (that is "more guests" / "upgrade" on that line), and
// no line may repeat one on another request of the wedding that is still open or already invoiced.
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').trim();

export function checkNotBilledTwice(input: {
  type: ChangeType;
  lines: { description: string }[];
  agreementLines: string[];
  otherRequests: { number: string; status: string; lines: { description: string }[] | null }[];
}): string | null {
  const agreed = new Set(input.agreementLines.map(norm));
  if (input.type === 'EXTRA_SERVICE') {
    const hit = input.lines.find((l) => agreed.has(norm(l.description)));
    if (hit) return `"${hit.description}" is already in the accepted agreement — raise it as more guests or an upgrade of that service instead`;
  }
  for (const r of input.otherRequests) {
    if (!['AWAITING_APPROVALS', 'INVOICED'].includes(r.status)) continue;
    const theirs = new Set((r.lines ?? []).map((l) => norm(l.description)));
    const hit = input.lines.find((l) => theirs.has(norm(l.description)));
    if (hit) return `"${hit.description}" is already on ${r.number} — it would be billed twice`;
  }
  return null;
}

// ── Where it stands ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Decision {
  party: Party;
  decision: 'APPROVED' | 'REJECTED';
}

export type Outcome = { kind: 'REJECTED'; party: Party } | { kind: 'READY' } | { kind: 'WAITING'; next: Party[] };

export function outcomeOf(required: { needsShaadiShopping: boolean; needsVenue: boolean; needsClient: boolean }, decisions: Decision[]): Outcome {
  const rejected = decisions.find((d) => d.decision === 'REJECTED');
  if (rejected) return { kind: 'REJECTED', party: rejected.party };
  const approved = new Set(decisions.filter((d) => d.decision === 'APPROVED').map((d) => d.party));
  const missing = partiesOf(required).filter((p) => !approved.has(p));
  if (missing.length === 0) return { kind: 'READY' };
  // The client approves last: they see the change once Shaadi Shopping and the venue have confirmed it.
  const beforeClient = missing.filter((p) => p !== 'CLIENT');
  return { kind: 'WAITING', next: beforeClient.length ? beforeClient : ['CLIENT'] };
}

// Recording an approval: who may press which button, and what must be said.
export function checkRecord(
  raw: { party: unknown; decision: unknown; channel: unknown; givenBy: unknown; note: unknown },
  ctx: { required: { needsShaadiShopping: boolean; needsVenue: boolean; needsClient: boolean }; decisions: Decision[] }
): Result<{ party: Party; decision: 'APPROVED' | 'REJECTED'; channel: Channel; givenBy: string | null; note: string | null }> {
  const party = raw.party as Party;
  if (!(party in PARTY_LABELS)) return fail('Whose decision is it?');
  if (!partiesOf(ctx.required).includes(party)) return fail(`This change does not need ${PARTY_LABELS[party]}'s approval`);
  if (ctx.decisions.some((d) => d.party === party)) return fail(`${PARTY_LABELS[party]} has already decided`);
  const decision = raw.decision;
  if (decision !== 'APPROVED' && decision !== 'REJECTED') return fail('Approve or reject?');
  const note = text(raw.note, 1000) || null;
  if (decision === 'REJECTED' && !note) return fail('Say why it was rejected');
  // Shaadi Shopping's own approval is the signed-in staff member pressing the button. The venue and the client approve outside the
  // staff screen (the client can also approve in My Wedding): staff record how and who.
  let channel: Channel;
  let givenBy: string | null = null;
  if (party === 'SHAADI_SHOPPING') {
    channel = 'IN_APP';
  } else {
    const c = RECORDED_CHANNELS.find((x) => x.id === raw.channel);
    if (!c) return fail('Say how they gave it (call, WhatsApp, in person, email)');
    channel = c.id;
    givenBy = text(raw.givenBy, 120);
    if (givenBy.length < 2) return fail(party === 'VENUE' ? 'Name the person at the venue who confirmed' : 'Name who in the family approved');
  }
  if (decision === 'APPROVED') {
    const o = outcomeOf(ctx.required, ctx.decisions);
    if (o.kind === 'WAITING' && !o.next.includes(party)) return fail(`${o.next.map((p) => PARTY_LABELS[p]).join(' and ')} must confirm first`);
  }
  return { ok: true, value: { party, decision, channel, givenBy, note } };
}

// ── "Add to the bill" in one step (19 Dec 2026, founder: "if I have to add more items I am not able to") ──────────────────────────
// Staff type the items and say how the customer agreed; the app then does the four steps above in order (ask → price → Shaadi
// Shopping's own approval → the venue's, when it touches the venue → the customer's) and the additional invoice is made. Every approval
// is still recorded with who gave it and how. "Ask the customer" stops before the customer's step: they approve in My Event.
export interface QuickAdd {
  title: string;
  description: string | null;
  weddingEventId: string | null;
  lines: unknown;
  affectsVenue: boolean;
  venue: { channel: RecordedChannel; givenBy: string } | null;
  client: { channel: RecordedChannel; givenBy: string } | null; // null = ask the customer in My Event
}

export function checkQuickAdd(raw: Record<string, unknown>): Result<QuickAdd> {
  const priced = priceLines(raw.lines);
  if (!priced.ok) return priced;
  const first = priced.value.lines[0].description;
  const title = text(raw.title, 140) || (priced.value.lines.length === 1 ? first : `${first} and ${priced.value.lines.length - 1} more`).slice(0, 140);
  const affectsVenue = raw.affectsVenue === true;
  const who = (r: unknown, whose: string): Result<{ channel: RecordedChannel; givenBy: string }> => {
    const o = (r ?? {}) as Record<string, unknown>;
    const c = RECORDED_CHANNELS.find((x) => x.id === o.channel);
    if (!c) return fail(`Say how ${whose} agreed (call, WhatsApp, in person, email)`);
    const givenBy = text(o.givenBy, 120);
    if (givenBy.length < 2) return fail(whose === 'the venue' ? 'Name the person at the venue who agreed' : 'Name who agreed for the customer');
    return { ok: true, value: { channel: c.id, givenBy } };
  };
  let venue: QuickAdd['venue'] = null;
  if (affectsVenue) {
    const v = who(raw.venue, 'the venue');
    if (!v.ok) return v;
    venue = v.value;
  }
  let client: QuickAdd['client'] = null;
  if (raw.clientAgreed === true) {
    const c = who(raw.client, 'the customer');
    if (!c.ok) return c;
    client = c.value;
  }
  const weddingEventId = typeof raw.weddingEventId === 'string' && raw.weddingEventId ? raw.weddingEventId : null;
  return { ok: true, value: { title, description: text(raw.description, 2000) || null, weddingEventId, lines: raw.lines, affectsVenue, venue, client } };
}
