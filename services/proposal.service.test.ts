/// <reference types="bun-types" />
import { describe, test, expect, mock, beforeEach } from 'bun:test';
import { ConflictError, ValidationError } from '@/lib/errors';
import { hashCustomerToken, newCustomerToken } from '@/lib/quotation/proposal';
import { FUNCTION_TYPES } from '@/lib/wedding/functions';

// All dependencies are passed in as fakes (createProposalService) — no shared module is mocked, so nothing leaks into
// other test files, and no real quotation, booking or activity is ever created. Only '@/lib/prisma' is stubbed because
// importing the service loads the real modules (the same stub every database-touching test in this repo uses).
type Row = Record<string, unknown> & { id: string; status: string; validUntil: Date | null; customerViewedAt: Date | null; changesRequestNote: string | null };
const TOKEN = newCustomerToken();
const FUTURE = new Date(Date.now() + 7 * 86_400_000);
const PAST = new Date(Date.now() - 86_400_000);

let row: Row;
const baseRow = (): Row => ({
  id: 'q1',
  quotationNumber: 'QTN-202610-0001',
  revision: 2,
  status: 'SENT',
  validUntil: FUTURE,
  acceptedAt: null,
  changesRequestedAt: null,
  changesRequestNote: null,
  customerViewedAt: null,
  customerTokenHash: hashCustomerToken(TOKEN),
  businessId: 'shaadi-shopping',
  subtotal: 100000, discount: 0, gstEnabled: false, gstAmount: 0, total: 100000, advanceAmount: 25000,
  terms: null, inclusions: null, exclusions: null, notes: 'internal',
  consultationId: 'c1', enquiryId: null, leadId: null,
  items: [{ sortOrder: 1, description: 'Hall', category: 'Venue', functionLabel: null, vendorId: 'v1', unitPrice: 100000, quantity: 1 }],
});

const findByCustomerTokenHash = mock(async (hash: string) => (row && row.customerTokenHash === hash ? { ...row } : null));
const findById = mock(async () => ({ ...row }));
const accept = mock(async () => { row.status = 'ACCEPTED'; return {}; });
const createBooking = mock(async () => ({ id: 'b1' }));
const expireOverdue = mock(async () => { if (row.status === 'SENT' && row.validUntil && row.validUntil < new Date()) row.status = 'EXPIRED'; });
const bookingSourceFacts = mock(async () => ({ name: 'Rahul & Priya', phone: '9876543210', city: 'Patna', dateText: '2026-11-18', guestCount: 350, eventType: 'wedding' }));
const activityCreate = mock(async () => ({}));
const applyCommercialEvent = mock(async () => 'NEGOTIATION');
const updateMany = mock(async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
  // { in: [...] } as Prisma reads it; anything else is an exact match.
  const matches = Object.entries(args.where).every(([k, v]) =>
    v && typeof v === 'object' && 'in' in v ? (v as { in: unknown[] }).in.includes(row[k]) : row[k] === v
  );
  if (!matches) return { count: 0 };
  Object.assign(row, args.data);
  return { count: 1 };
});
const tx = { quotation: { updateMany, findUnique: mock(async () => ({ changesRequestNote: row.changesRequestNote })) } };

mock.module('@/lib/prisma', () => ({ prisma: {} }));
const { createProposalService, ProposalNotFoundError } = await import('./proposal.service');
// The linked vendor as the database would return it for the public-profile select (owner contact fields are not selected).
const hallRow = {
  id: 'v1', name: 'Swayamvar Hall', slug: 'swayamvar-hall-patna', status: 'PUBLISHED', city: 'Patna', area: 'Boring Road', image: '', images: [], virtualTourVideo: '', description: 'Grand hall',
  features: ['AC'], guestCapacity: 500, venueType: 'indoor', rating: 0, reviewCount: 0, category: { name: 'Venues' },
};
const vendorFindMany = mock(async (args?: unknown) => (void args, [hallRow]));
const confirmedRows = [
  { vendor: { name: 'Artistic Mehndi Studio', category: { name: 'Mehndi' } }, weddingEvent: { type: 'WEDDING', label: null, date: new Date('2026-11-18T12:00:00Z'), venueName: null } },
];
const vendorBookingFindMany = mock(async (args?: unknown) => (void args, confirmedRows));
// "What we offer" lists, by business. BusinessOffering is not an owned table — the service must always name the business.
const offeringRows: Record<string, { id: string; function: string | null; name: string; price: number; perPlate: boolean }[]> = {
  'venue-1': [
    { id: 'o-lawn', function: 'HALDI', name: 'Lawn', price: 25000, perPlate: false },
    { id: 'o-plate', function: 'HALDI', name: 'Veg plate', price: 450, perPlate: true },
    { id: 'o-hall', function: 'RECEPTION', name: 'Banquet hall', price: 150000, perPlate: false },
  ],
  'venue-2': [{ id: 'o-other', function: 'HALDI', name: 'Another venue’s lawn', price: 1, perPlate: false }],
  // A business whose price list is not tied to functions at all.
  'venue-3': [{ id: 'o-any', function: null, name: 'Car with driver', price: 5000, perPlate: false }],
};
const offerings = mock(async (businessId: string) => offeringRows[businessId] ?? []);
const db = { ...tx, vendor: { findMany: vendorFindMany }, vendorBooking: { findMany: vendorBookingFindMany }, $transaction: mock(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
const paymentsView = { state: 'NOT_STARTED', received: 0, receipts: [] as { number: string; reference: string | null }[], submissions: [], canSubmit: true };
const paymentsForProposal = mock(async (id: string) => (void id, paymentsView));
const paymentSubmit = mock(async () => ({ submitted: true as const }));
const reviewsView = { defaultName: 'Rahul & Priya', items: [] };
const reviewsForProposal = mock(async (bookingId: unknown, name: unknown) => (void bookingId, void name, reviewsView));
const reviewSubmit = mock(async (bookingId: unknown, vendorBookingId: unknown, raw: unknown) => (void bookingId, void vendorBookingId, void raw, { submitted: true as const }));
// "Your booking" on a business's own link: the agreement's money and the wedding it became (null = none yet).
let agreementMoney: Record<string, unknown> = { exists: false };
let weddingRow: Record<string, unknown> | null = null;
const moneyFor = mock(async (id: string, now?: Date) => (void id, void now, agreementMoney));
const weddingFor = mock(async (id: string) => (void id, weddingRow));
// Where a business's own customers pay (its Settings). null = it has not said.
let venuePayee: { vpa: string; payee: string } | null = null;
const payToFor = mock(async (businessId: string) => (void businessId, venuePayee));
// "Your hall" on a venue's own link (null = the lookup fails).
let hallRows: import('@/lib/quotation/proposalHalls').ProposalHall[] | null = [];
const hallsFor = mock(async (enquiryId: string) => { void enquiryId; if (!hallRows) throw new Error('db down'); return hallRows; });
const proposalService = createProposalService({
  db: db as never,
  findByTokenHash: findByCustomerTokenHash as never,
  findById: findById as never,
  expireOverdue: expireOverdue as never,
  sourceFacts: bookingSourceFacts as never,
  accept: accept as never,
  createBooking: createBooking as never,
  logActivity: activityCreate as never,
  applyEvent: applyCommercialEvent as never,
  payments: { forProposal: paymentsForProposal as never, submit: paymentSubmit as never },
  reviews: { forProposal: reviewsForProposal as never, submit: reviewSubmit as never },
  brand: (async (id: string) => (id.startsWith('venue-') ? { name: 'Swayamvar Hall', phone: '9876500000', isPlatform: false } : { name: 'Shaadi Shopping', phone: null, isPlatform: true })) as never,
  offerings: offerings as never,
  money: moneyFor as never,
  wedding: weddingFor as never,
  payTo: payToFor as never,
  halls: hallsFor as never,
});

beforeEach(() => {
  row = baseRow();
  agreementMoney = { exists: false };
  weddingRow = null;
  venuePayee = null;
  hallRows = [];
  hallsFor.mockClear();
  payToFor.mockClear();
  moneyFor.mockClear();
  weddingFor.mockClear();
  for (const m of [findByCustomerTokenHash, findById, accept, createBooking, expireOverdue, activityCreate, applyCommercialEvent, updateMany, vendorFindMany, vendorBookingFindMany, paymentsForProposal, paymentSubmit, reviewsForProposal, reviewSubmit, offerings]) m.mockClear();
  accept.mockImplementation(async () => { row.status = 'ACCEPTED'; return {}; });
  createBooking.mockImplementation(async () => ({ id: 'b1' }));
});

describe('view', () => {
  test('a malformed token is "not valid" without touching the database', async () => {
    expect(await proposalService.view('nope')).toBeNull();
    expect(await proposalService.view(undefined)).toBeNull();
    expect(findByCustomerTokenHash).not.toHaveBeenCalled();
  });

  test('an unknown / revoked token is "not valid"', async () => {
    expect(await proposalService.view(newCustomerToken())).toBeNull();
  });

  test.each(['DRAFT', 'SUPERSEDED'])('%s → generic "not valid"', async (status) => {
    row.status = status;
    expect(await proposalService.view(TOKEN)).toBeNull();
  });

  test('REJECTED → the link still opens, read-only, and says it is closed (6 Dec 2026)', async () => {
    row.status = 'REJECTED';
    expect((await proposalService.view(TOKEN))?.state).toBe('CLOSED');
  });

  test('a live proposal renders, and the FIRST view is tracked exactly once', async () => {
    const p = await proposalService.view(TOKEN);
    expect(p?.state).toBe('OPEN');
    expect(p?.couple.name).toBe('Rahul & Priya');
    expect(p?.items[0].vendor?.name).toBe('Swayamvar Hall');
    expect(p?.items[0].vendor?.profile?.url).toBe('/venues/swayamvar-hall-patna');
    expect(JSON.stringify(p)).not.toContain('internal');
    expect(JSON.stringify(p)).not.toContain('9876543210');
    expect(row.customerViewedAt).toBeInstanceOf(Date);
    expect(activityCreate).toHaveBeenCalledTimes(1);
    expect((activityCreate.mock.calls[0] as unknown[])[0]).toMatchObject({ type: 'PROPOSAL_VIEWED' });

    await proposalService.view(TOKEN);
    expect(activityCreate).toHaveBeenCalledTimes(1); // second view: no new entry
  });

  test('a link-preview bot fetch (trackView: false) does not count as the first view', async () => {
    expect((await proposalService.view(TOKEN, { trackView: false }))?.state).toBe('OPEN');
    expect(row.customerViewedAt).toBeNull();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  test('past its valid-until → the explicit EXPIRED state (not the generic page)', async () => {
    row.validUntil = PAST;
    expect((await proposalService.view(TOKEN))?.state).toBe('EXPIRED');
  });

  test('ACCEPTED stays viewable (thank-you state)', async () => {
    row.status = 'ACCEPTED';
    expect((await proposalService.view(TOKEN))?.state).toBe('ACCEPTED');
  });
});

describe('view — Step 7: vendor public profile and confirmed vendors', () => {
  test('the vendor query selects public profile fields only — never owner contact or bank details', async () => {
    await proposalService.view(TOKEN);
    const select = (vendorFindMany.mock.calls[0][0] as { select: Record<string, unknown> }).select;
    for (const hidden of ['ownerName', 'ownerPhone', 'ownerEmail', 'paymentDetails', 'defaultTerms', 'priceMin', 'priceMax']) expect(select).not.toHaveProperty(hidden);
  });

  test('an open proposal never reads vendor bookings', async () => {
    const p = await proposalService.view(TOKEN);
    expect(vendorBookingFindMany).not.toHaveBeenCalled();
    expect(p?.confirmedVendors).toEqual([]);
    expect(p?.booked).toBe(false);
  });

  test('accepted + booked: confirmed vendors of the wedding made from THIS booking only, CONFIRMED only, no prices read', async () => {
    row.status = 'ACCEPTED';
    row.booking = { id: 'booking-1', status: 'CONFIRMED' };
    const p = await proposalService.view(TOKEN);
    const args = vendorBookingFindMany.mock.calls[0][0] as { where: unknown; select: Record<string, unknown> };
    expect(args.where).toEqual({ status: 'CONFIRMED', provider: 'VENDOR', wedding: { sourceBookingId: 'booking-1' } });
    expect(args.select).not.toHaveProperty('agreedPrice');
    expect(p?.booked).toBe(true);
    expect(p?.confirmedVendors).toEqual([{ name: 'Artistic Mehndi Studio', category: 'Mehndi', function: 'WEDDING', date: '2026-11-18T12:00:00.000Z', venueName: null }]);
  });

  test('accepted without a booking: no vendor bookings are read', async () => {
    row.status = 'ACCEPTED';
    row.booking = null;
    const p = await proposalService.view(TOKEN);
    expect(vendorBookingFindMany).not.toHaveBeenCalled();
    expect(p?.booked).toBe(false);
  });
});

describe('accept', () => {
  test('uses the existing accept (channel ONLINE, no staff actor), then the existing createBooking', async () => {
    const res = await proposalService.accept(TOKEN);
    expect(res).toEqual({ state: 'ACCEPTED', bookingCreated: true, alreadyAccepted: false });
    expect(accept).toHaveBeenCalledTimes(1);
    const [id, input, actor] = accept.mock.calls[0] as unknown as [string, { channel: string }, string | null];
    expect(id).toBe('q1');
    expect(input.channel).toBe('ONLINE');
    expect(actor).toBeNull();
    expect(createBooking).toHaveBeenCalledWith('q1', {}, null);
  });

  test('booking cannot be created yet (e.g. no clear wedding date) → acceptance still stands, no error for the couple', async () => {
    createBooking.mockImplementation(async () => { throw new ValidationError('Add the wedding date'); });
    expect(await proposalService.accept(TOKEN)).toEqual({ state: 'ACCEPTED', bookingCreated: false, alreadyAccepted: false });
  });

  test('idempotent: accepting again (refresh / double click) does nothing and still says accepted', async () => {
    await proposalService.accept(TOKEN);
    const again = await proposalService.accept(TOKEN);
    expect(again).toEqual({ state: 'ACCEPTED', bookingCreated: false, alreadyAccepted: true });
    expect(accept).toHaveBeenCalledTimes(1);
    expect(createBooking).toHaveBeenCalledTimes(1);
  });

  test('a racing second request that loses the lock is treated as already accepted — no second booking attempt', async () => {
    accept.mockImplementation(async () => { row.status = 'ACCEPTED'; throw new ConflictError('This quotation is already accepted'); });
    expect(await proposalService.accept(TOKEN)).toEqual({ state: 'ACCEPTED', bookingCreated: false, alreadyAccepted: true });
    expect(createBooking).not.toHaveBeenCalled();
  });

  test('a real failure of accept (still SENT) is not hidden', async () => {
    accept.mockImplementation(async () => { throw new Error('db down'); });
    await expect(proposalService.accept(TOKEN)).rejects.toThrow('db down');
    expect(createBooking).not.toHaveBeenCalled();
  });

  test('expired → cannot be accepted; invalid → generic not-found', async () => {
    row.validUntil = PAST;
    await expect(proposalService.accept(TOKEN)).rejects.toBeInstanceOf(ConflictError);
    row = baseRow();
    row.status = 'SUPERSEDED';
    await expect(proposalService.accept(TOKEN)).rejects.toBeInstanceOf(ProposalNotFoundError);
    await expect(proposalService.accept('bad')).rejects.toBeInstanceOf(ProposalNotFoundError);
    expect(accept).not.toHaveBeenCalled();
  });
});

describe('requestChanges', () => {
  test('records the note, logs it, moves the stage — and never touches the quotation content or calls accept/revise', async () => {
    const before = { ...row, items: [...(row.items as unknown[])] };
    await proposalService.requestChanges(TOKEN, '  Please reduce decoration  ');
    expect(row.changesRequestNote).toContain('Please reduce decoration');
    expect(row.changesRequestedAt).toBeInstanceOf(Date);
    for (const field of ['status', 'total', 'subtotal', 'discount', 'advanceAmount', 'terms', 'validUntil']) expect(row[field]).toEqual((before as Record<string, unknown>)[field]);
    expect(row.items).toEqual(before.items);
    const data = (updateMany.mock.calls.at(-1) as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(Object.keys(data).sort()).toEqual(['changesRequestNote', 'changesRequestedAt']);
    expect((activityCreate.mock.calls.at(-1) as unknown[])[0]).toMatchObject({ type: 'QUOTATION_CHANGES_REQUESTED', detail: 'Please reduce decoration' });
    expect(applyCommercialEvent).toHaveBeenCalledWith(tx, 'CONSULTATION', 'c1', 'CHANGES_REQUESTED', null);
    expect(accept).not.toHaveBeenCalled();
  });

  test('a second request is appended to the first', async () => {
    await proposalService.requestChanges(TOKEN, 'Reduce decoration');
    await proposalService.requestChanges(TOKEN, 'Catering for 300');
    expect(row.changesRequestNote).toContain('Reduce decoration');
    expect(row.changesRequestNote).toContain('Catering for 300');
  });

  test('empty or too-long note is refused before anything is written', async () => {
    await expect(proposalService.requestChanges(TOKEN, '   ')).rejects.toBeInstanceOf(ValidationError);
    await expect(proposalService.requestChanges(TOKEN, 'x'.repeat(1001))).rejects.toBeInstanceOf(ValidationError);
    expect(updateMany).not.toHaveBeenCalled();
  });

  test('accepted or expired proposals cannot be changed; invalid links get the generic answer', async () => {
    row.status = 'ACCEPTED';
    await expect(proposalService.requestChanges(TOKEN, 'x')).rejects.toBeInstanceOf(ConflictError);
    row = baseRow();
    row.validUntil = PAST;
    await expect(proposalService.requestChanges(TOKEN, 'x')).rejects.toBeInstanceOf(ConflictError);
    await expect(proposalService.requestChanges(newCustomerToken(), 'x')).rejects.toBeInstanceOf(ProposalNotFoundError);
  });
});

describe('payments (Roadmap 1.3)', () => {
  test('an open proposal carries no payments and never reads them', async () => {
    const view = await proposalService.view(TOKEN);
    expect(view?.payments).toBeNull();
    expect(paymentsForProposal).not.toHaveBeenCalled();
  });

  test('an accepted proposal carries its payments section', async () => {
    row.status = 'ACCEPTED';
    row.acceptedAt = new Date();
    const view = await proposalService.view(TOKEN);
    expect(paymentsForProposal).toHaveBeenCalledWith('q1');
    expect(view?.payments).toEqual(paymentsView as never);
  });

  test('a payments failure never hides the accepted proposal', async () => {
    row.status = 'ACCEPTED';
    paymentsForProposal.mockImplementationOnce(async () => { throw new Error('db down'); });
    const view = await proposalService.view(TOKEN);
    expect(view?.number).toBe('QTN-202610-0001');
    expect(view?.payments).toBeNull();
  });

  test('a venue’s own quotation never shows Shaadi Shopping’s payment details; with no booking or no UPI of its own it takes no "I have paid"', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    row.acceptedAt = new Date();
    venuePayee = { vpa: 'swayamvar@okhdfcbank', payee: 'Swayamvar Hall' };
    agreementMoney = { exists: false }; // accepted, the booking not made yet
    expect((await proposalService.view(TOKEN))?.payments).toBeNull();
    await expect(proposalService.submitPayment(TOKEN, { amount: 1000, utr: '123456789012' }, null)).rejects.toThrow('Please contact Swayamvar Hall about your payment');
    venuePayee = null; // booked, but the venue has not said where it is paid
    agreementMoney = { exists: true, bookingId: 'b1', weddingId: null, agreementTotal: 100000, received: 0, outstanding: 100000, remaining: 25000, bookingConfirmed: false, payments: [] };
    const view = await proposalService.view(TOKEN);
    expect(view?.brand.isPlatform).toBe(false);
    expect(view?.payments).toBeNull();
    expect(paymentsForProposal).not.toHaveBeenCalled();
    await expect(proposalService.submitPayment(TOKEN, { amount: 1000, utr: '123456789012' }, null)).rejects.toThrow('Please contact Swayamvar Hall about your payment');
    expect(paymentSubmit).not.toHaveBeenCalled();
  });

  test('a venue’s own booked quotation: the couple pays the VENUE’s UPI, and "I have paid" is recorded for the venue to check', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    row.acceptedAt = new Date();
    venuePayee = { vpa: 'swayamvar@okhdfcbank', payee: 'Swayamvar Hall' };
    agreementMoney = { exists: true, bookingId: 'b1', weddingId: null, agreementTotal: 100000, received: 0, outstanding: 100000, remaining: 25000, bookingConfirmed: false, payments: [] };
    const view = await proposalService.view(TOKEN);
    expect(view?.payments).toEqual(paymentsView as never);
    expect(payToFor).toHaveBeenCalledWith('venue-1');
    expect(paymentsForProposal.mock.calls.at(-1)).toEqual(['q1', venuePayee] as never);
    await expect(proposalService.submitPayment(TOKEN, { amount: 25000, utr: '123456789012' }, null)).resolves.toEqual({ submitted: true, payments: paymentsView as never });
    expect((paymentSubmit.mock.calls.at(-1) as unknown as unknown[])[3]).toEqual(venuePayee);
    // The receipts on a venue's link never carry the reference the venue typed when it recorded the money.
    paymentsForProposal.mockImplementationOnce(async () => ({ ...paymentsView, receipts: [{ number: 'RCPT-1', reference: 'CHEQUE 000123' }] }));
    const withReceipt = await proposalService.view(TOKEN);
    expect(withReceipt?.payments?.receipts).toEqual([{ number: 'RCPT-1', reference: null }] as never);
    expect(JSON.stringify(withReceipt)).not.toContain('000123');
    // Shaadi Shopping's own quotation still names no payee: the claim service uses Shaadi Shopping's own UPI.
    row.businessId = 'shaadi-shopping';
    await proposalService.submitPayment(TOKEN, { amount: 1000, utr: '123456789013' }, null);
    expect((paymentSubmit.mock.calls.at(-1) as unknown as unknown[]).length).toBe(3);
    expect(paymentsForProposal.mock.calls.at(-1)).toEqual(['q1'] as never);
  });

  test('"I have paid" only on an accepted proposal; invalid links get the generic answer', async () => {
    await expect(proposalService.submitPayment(TOKEN, { amount: 1000, utr: '123456789012' }, null)).rejects.toBeInstanceOf(ConflictError);
    expect(paymentSubmit).not.toHaveBeenCalled();
    await expect(proposalService.submitPayment(newCustomerToken(), { amount: 1000, utr: '123456789012' }, null)).rejects.toBeInstanceOf(ProposalNotFoundError);
    row.status = 'ACCEPTED';
    await expect(proposalService.submitPayment(TOKEN, { amount: 1000, utr: '123456789012' }, null)).resolves.toEqual({ submitted: true, payments: paymentsView as never });
    expect((paymentSubmit.mock.calls.at(-1) as unknown as [{ id: string }])[0].id).toBe('q1');
  });
});

describe('reviews (Roadmap 1.4)', () => {
  test('a venue’s own quotation shows no reviews and takes none — Shaadi Shopping’s staff could not publish them', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    row.acceptedAt = new Date();
    row.booking = { id: 'b1', status: 'CONFIRMED' };
    expect((await proposalService.view(TOKEN))?.reviews).toBeNull();
    expect(reviewsForProposal).not.toHaveBeenCalled();
    await expect(proposalService.submitReview(TOKEN, 'vb1', { rating: 5, authorName: 'Priya' })).rejects.toThrow('Reviews are not available on this proposal');
    expect(reviewSubmit).not.toHaveBeenCalled();
  });

  test('an open proposal never reads reviews', async () => {
    const view = await proposalService.view(TOKEN);
    expect(view?.reviews).toBeNull();
    expect(reviewsForProposal).not.toHaveBeenCalled();
  });

  test('an accepted proposal asks for reviews of the booking it became', async () => {
    row.status = 'ACCEPTED';
    row.booking = { id: 'b1', status: 'CONFIRMED' };
    const view = await proposalService.view(TOKEN);
    expect(reviewsForProposal).toHaveBeenCalledWith('b1', 'Rahul & Priya');
    expect(view?.reviews).toEqual(reviewsView as never);
  });

  test('a reviews failure never hides the proposal', async () => {
    row.status = 'ACCEPTED';
    reviewsForProposal.mockImplementationOnce(async () => { throw new Error('db down'); });
    const view = await proposalService.view(TOKEN);
    expect(view?.number).toBe('QTN-202610-0001');
    expect(view?.reviews).toBeNull();
  });

  test('a review is only accepted on an accepted proposal, for its own booking', async () => {
    await expect(proposalService.submitReview(TOKEN, 'vb1', { rating: 5 })).rejects.toBeInstanceOf(ConflictError);
    await expect(proposalService.submitReview(newCustomerToken(), 'vb1', { rating: 5 })).rejects.toBeInstanceOf(ProposalNotFoundError);
    expect(reviewSubmit).not.toHaveBeenCalled();
    row.status = 'ACCEPTED';
    row.booking = { id: 'b1', status: 'CONFIRMED' };
    await expect(proposalService.submitReview(TOKEN, 'vb1', { rating: 5, authorName: 'Priya' })).resolves.toEqual({ submitted: true, reviews: reviewsView as never });
    expect(reviewSubmit).toHaveBeenCalledWith('b1', 'vb1', { rating: 5, authorName: 'Priya' });
  });
});

describe('brand on the couple’s link (D8)', () => {
  test('Shaadi Shopping’s quotation shows Shaadi Shopping', async () => {
    expect((await proposalService.view(TOKEN))?.brand).toEqual({ name: 'Shaadi Shopping', phone: null, isPlatform: true, gstin: null }); // GSTIN: frozen on the quotation, else Shaadi Shopping's own (none here)
  });

  test('a venue’s own quotation shows the venue and its number', async () => {
    row.businessId = 'venue-1';
    expect((await proposalService.view(TOKEN))?.brand).toEqual({ name: 'Swayamvar Hall', phone: '9876500000', isPlatform: false, gstin: null }); // the GST number is the quotation's own frozen one — none here
  });
});

describe('Add an event — what the couple sees', () => {
  test('a venue’s own open proposal lists what THAT venue offers, function by function, with starting prices', async () => {
    row.businessId = 'venue-1';
    const p = await proposalService.view(TOKEN);
    expect(offerings).toHaveBeenCalledWith('venue-1');
    expect(p?.addable).toEqual([
      { function: 'HALDI', label: 'Haldi', items: [{ id: 'o-lawn', name: 'Lawn', price: '₹25,000' }, { id: 'o-plate', name: 'Veg plate', price: '₹450 per plate' }] },
      { function: 'RECEPTION', label: 'Reception', items: [{ id: 'o-hall', name: 'Banquet hall', price: '₹1,50,000' }] },
    ]);
  });

  test('Shaadi Shopping’s proposal has nothing to add and reads no price list', async () => {
    expect((await proposalService.view(TOKEN))?.addable).toEqual([]);
    expect(offerings).not.toHaveBeenCalled();
  });

  test('an accepted or expired venue proposal no longer offers it', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    expect((await proposalService.view(TOKEN))?.addable).toEqual([]);
    row = baseRow();
    row.businessId = 'venue-1';
    row.validUntil = PAST;
    expect((await proposalService.view(TOKEN))?.addable).toEqual([]);
    expect(offerings).not.toHaveBeenCalled();
  });
});

describe('your hall, on a venue’s own link', () => {
  const held = { hall: 'Royal Banquet', date: '2027-02-14', shift: 'NIGHT' as const, status: 'HELD' as const, heldUntil: '2026-11-19T18:29:59.999Z', blockedBy: null };
  test('a venue’s own proposal shows the halls of its enquiry', async () => {
    row.businessId = 'venue-1';
    hallRows = [held];
    const p = await proposalService.view(TOKEN);
    expect(hallsFor).toHaveBeenCalledWith('c1');
    expect(p?.halls).toEqual([held]);
  });
  test('Shaadi Shopping’s proposal shows none and reads none', async () => {
    hallRows = [held];
    expect((await proposalService.view(TOKEN))?.halls).toEqual([]);
    expect(hallsFor).not.toHaveBeenCalled();
  });
  test('a failure never hides the proposal', async () => {
    row.businessId = 'venue-1';
    hallRows = null;
    const p = await proposalService.view(TOKEN);
    expect(p?.number).toBeTruthy();
    expect(p?.halls).toEqual([]);
  });
});

describe('your booking, on a business’s own link', () => {
  const booked = { exists: true, weddingId: null, agreementTotal: 100000, received: 10000, outstanding: 90000, remaining: 15000, bookingConfirmed: false, payments: [{ id: 'p1', amount: 10000, method: 'UPI', reference: 'UTR-SECRET', paidAt: '2026-10-09T08:00:00.000Z', recordedByName: 'Owner' }] };

  test('accepted and booked: the money, read-only — no reference numbers, no staff names; Shaadi Shopping’s payments view is not used', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    agreementMoney = booked;
    const view = await proposalService.view(TOKEN);
    expect(view?.yourBooking).toEqual({ confirmed: false, total: 100000, received: 10000, outstanding: 90000, toConfirm: 15000, payments: [{ amount: 10000, method: 'UPI', paidOn: '2026-10-09' }], wedding: null });
    expect(JSON.stringify(view)).not.toContain('UTR-SECRET');
    expect(view?.payments).toBeNull();
    expect(weddingFor).not.toHaveBeenCalled();
  });

  test('confirmed and a wedding: its number, date and functions', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    agreementMoney = { ...booked, weddingId: 'w1', received: 25000, outstanding: 75000, remaining: 0, bookingConfirmed: true };
    weddingRow = { weddingNumber: 'SWA-WED-2099-0001', status: 'PLANNING', primaryDate: new Date('2099-12-09T00:00:00Z'), events: [{ type: 'HALDI', label: null, date: new Date('2099-12-09T00:00:00Z') }, { type: 'WEDDING', label: null, date: new Date('2099-12-09T00:00:00Z') }] };
    const view = await proposalService.view(TOKEN);
    expect(weddingFor).toHaveBeenCalledWith('w1');
    expect(view?.yourBooking).toMatchObject({ confirmed: true, toConfirm: 0, wedding: { number: 'SWA-WED-2099-0001', date: '2099-12-09', state: 'UPCOMING', functions: ['Haldi', 'Wedding'] } });
  });

  test('not shown before the booking exists, before acceptance, or on Shaadi Shopping’s own link', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    expect((await proposalService.view(TOKEN))?.yourBooking).toBeNull(); // accepted, the booking not made yet
    row.status = 'SENT';
    agreementMoney = booked;
    expect((await proposalService.view(TOKEN))?.yourBooking).toBeNull();
    row.businessId = 'shaadi-shopping';
    row.status = 'ACCEPTED';
    moneyFor.mockClear();
    expect((await proposalService.view(TOKEN))?.yourBooking).toBeNull();
    expect(moneyFor).not.toHaveBeenCalled();
  });

  test('a failure loading it never hides the proposal', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    moneyFor.mockImplementationOnce(async () => { throw new Error('database unavailable'); });
    expect(await proposalService.view(TOKEN)).toMatchObject({ state: 'ACCEPTED', yourBooking: null });
  });
});

describe('requestEvent', () => {
  test('records the function and the ticked offerings in the venue’s own words and prices — the quotation is not touched', async () => {
    row.businessId = 'venue-1';
    const before = { ...row, items: [...(row.items as unknown[])] };
    await proposalService.requestEvent(TOKEN, { function: 'HALDI', offeringIds: ['o-plate', 'o-lawn'], note: ' About 150 guests ' });
    expect(row.changesRequestNote).toContain('Please add Haldi: Lawn (from ₹25,000), Veg plate (from ₹450 per plate).\nAbout 150 guests');
    expect(row.changesRequestedAt).toBeInstanceOf(Date);
    for (const field of ['status', 'total', 'subtotal', 'discount', 'advanceAmount', 'terms', 'validUntil']) expect(row[field]).toEqual((before as Record<string, unknown>)[field]);
    expect(row.items).toEqual(before.items);
    const data = (updateMany.mock.calls.at(-1) as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(Object.keys(data).sort()).toEqual(['changesRequestNote', 'changesRequestedAt']);
    expect((activityCreate.mock.calls.at(-1) as unknown[])[0]).toMatchObject({
      type: 'QUOTATION_CHANGES_REQUESTED',
      summary: 'The couple asked to add Haldi on proposal QTN-202610-0001 (revision 2)',
    });
    expect(applyCommercialEvent).toHaveBeenCalledWith(tx, 'CONSULTATION', 'c1', 'CHANGES_REQUESTED', null);
    expect(accept).not.toHaveBeenCalled();
  });

  test('an item for any function can be ticked for whichever function is asked for', async () => {
    row.businessId = 'venue-3';
    expect((await proposalService.view(TOKEN))?.addable).toHaveLength(FUNCTION_TYPES.length);
    await proposalService.requestEvent(TOKEN, { function: 'SANGEET', offeringIds: ['o-any', 'o-lawn'] });
    expect(row.changesRequestNote).toContain('Please add Sangeet: Car with driver (from ₹5,000).');
  });

  test('nothing ticked is fine: the venue is asked for the function alone', async () => {
    row.businessId = 'venue-1';
    await proposalService.requestEvent(TOKEN, { function: 'RECEPTION' });
    expect(row.changesRequestNote).toContain('Please add Reception.');
  });

  test('a tick that is not on THIS venue’s list for THAT function is ignored — another venue’s row, another function’s row, a made-up id', async () => {
    row.businessId = 'venue-1';
    await proposalService.requestEvent(TOKEN, { function: 'HALDI', offeringIds: ['o-other', 'o-hall', 'made-up', 'o-lawn'] });
    expect(offerings).toHaveBeenCalledWith('venue-1');
    expect(row.changesRequestNote).toContain('Please add Haldi: Lawn (from ₹25,000).');
    expect(row.changesRequestNote).not.toContain('Another venue');
    expect(row.changesRequestNote).not.toContain('Banquet hall');
  });

  test('a function the venue has nothing listed for, or any function on a Shaadi Shopping proposal, is refused before anything is written', async () => {
    row.businessId = 'venue-1';
    await expect(proposalService.requestEvent(TOKEN, { function: 'MEHNDI' })).rejects.toBeInstanceOf(ValidationError);
    row = baseRow();
    await expect(proposalService.requestEvent(TOKEN, { function: 'HALDI' })).rejects.toBeInstanceOf(ValidationError);
    expect(updateMany).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  test('a bad request is refused before the link is even looked up', async () => {
    await expect(proposalService.requestEvent(TOKEN, { function: 'PARTY' })).rejects.toBeInstanceOf(ValidationError);
    await expect(proposalService.requestEvent(TOKEN, null)).rejects.toBeInstanceOf(ValidationError);
    await expect(proposalService.requestEvent(TOKEN, { function: 'HALDI', note: 'x'.repeat(501) })).rejects.toBeInstanceOf(ValidationError);
    expect(findByCustomerTokenHash).not.toHaveBeenCalled();
  });

  test('accepted or expired proposals cannot add an event; invalid links get the generic answer', async () => {
    row.businessId = 'venue-1';
    row.status = 'ACCEPTED';
    await expect(proposalService.requestEvent(TOKEN, { function: 'HALDI' })).rejects.toBeInstanceOf(ConflictError);
    row = baseRow();
    row.businessId = 'venue-1';
    row.validUntil = PAST;
    await expect(proposalService.requestEvent(TOKEN, { function: 'HALDI' })).rejects.toBeInstanceOf(ConflictError);
    await expect(proposalService.requestEvent(newCustomerToken(), { function: 'HALDI' })).rejects.toBeInstanceOf(ProposalNotFoundError);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
