// Deterministic, self-cleaning fixtures for the real-database tests.
//
// Every row a test creates hangs off a Consultation carrying MARKER in its message, so purge() can find and remove
// EVERYTHING a run made — including leftovers from a run that crashed halfway. Tests never borrow or change the
// existing staging data (apart from reading a few vendors), so they are repeatable and leave the database as found.
import { deleteTestInvoices } from './invoices';
import { randomUUID } from 'node:crypto';
import { inDays, type App } from './app';

export const MARKER = '[[dbtest]]';
export const PLANTED_INVOICE_CLIENT = 'DBTEST planted';

type ConsultationOverrides = Partial<{ name: string; phone: string; city: string | null; weddingDate: string; guestCount: number; totalBudget: number }>;

export function createFixtures(app: App) {
  const { prisma, quotationService, bookingService } = app;
  const runId = randomUUID().slice(0, 8);
  let counter = 0;

  async function consultation(overrides: ConsultationOverrides = {}) {
    counter += 1;
    return prisma.consultation.create({
      data: {
        name: overrides.name ?? `DBTEST ${runId} #${counter}`,
        phone: overrides.phone ?? '9000000000',
        city: overrides.city === undefined ? 'Patna' : overrides.city,
        weddingDate: overrides.weddingDate ?? '2026-12-05',
        days: 1,
        guestCount: overrides.guestCount ?? 500,
        totalBudget: overrides.totalBudget,
        message: `${MARKER} ${runId}`,
      },
    });
  }

  // A few real vendors, read-only, in a stable order (their bookings are deleted with the test wedding).
  async function vendors(count: number) {
    const rows = await prisma.vendor.findMany({ orderBy: { slug: 'asc' }, take: count, select: { id: true, name: true } });
    if (rows.length < count) throw new Error(`the test database needs at least ${count} vendors`);
    return rows;
  }

  const line = (description: string, unitPrice: number, quantity = 1, vendorId?: string, category?: string) => ({
    description,
    unitPrice,
    quantity,
    vendorId,
    category,
  });
  // A line for the Wedding function (on the wedding date). Since the PR A correction a line that names no function is a service of the
  // wedding with no function, so tests that need "the Wedding function" say so, as a real quotation would.
  const atWedding = <L extends ReturnType<typeof line>>(l: L) => ({ ...l, functionLabel: 'Wedding' }) as L;

  async function sentQuote(consultationId: string, input: { items?: ReturnType<typeof line>[]; advance?: number; discount?: number } = {}) {
    const [vendor] = await vendors(1);
    const draft = await quotationService.create(
      'CONSULTATION',
      consultationId,
      {
        items: input.items ?? [atWedding(line('Venue hire', 300000, 1, vendor.id))],
        advanceAmount: input.advance ?? 100000,
        discount: input.discount,
        validUntil: inDays(10),
      },
      null
    );
    await quotationService.send(draft.id, null);
    return draft;
  }

  async function acceptedQuote(consultationId: string, input: Parameters<typeof sentQuote>[1] = {}) {
    const sent = await sentQuote(consultationId, input);
    return quotationService.accept(sent.id, { channel: 'WHATSAPP', note: 'db test' }, null);
  }

  // accepted quote → booking (agreement + advance invoice made) → the 25% confirmation payment is recorded (Money v1: the server refuses to
  // confirm without it) → CONFIRMED (not yet converted: the caller decides when to convert). Recorded through the payment service
  // WITHOUT the automatic confirmation, so the caller still controls when the wedding is made.
  async function confirmedBooking(consultationId: string, input: Parameters<typeof sentQuote>[1] = {}) {
    const { quotation, booking } = await bookedQuote(consultationId, input);
    await payConfirmation(quotation.id);
    await bookingService.update(booking.id, { status: 'CONFIRMED' });
    return { quotation, booking };
  }

  // accepted quote → booking, nothing paid yet.
  async function bookedQuote(consultationId: string, input: Parameters<typeof sentQuote>[1] = {}) {
    const quotation = await acceptedQuote(consultationId, input);
    const booking = await quotationService.createBooking(quotation.id, {}, null);
    return { quotation, booking };
  }

  // Receives exactly what the agreement needs to confirm the booking (or a given amount), as cash.
  async function payConfirmation(quotationId: string, amount?: number) {
    const agreement = await prisma.commercialAgreement.findFirstOrThrow({ where: { confirmationId: null, quotationId } });
    return app.agreement.recordAgreementPayment(quotationId, { amount: amount ?? agreement.confirmationAmount, method: 'CASH' }, null);
  }

  // Removes everything any run (this one or a crashed earlier one) created.
  async function purge() {
    const ids = (await prisma.consultation.findMany({ where: { message: { startsWith: MARKER } }, select: { id: true } })).map((c) => c.id);
    const bookingIds = (await prisma.booking.findMany({ where: { consultationId: { in: ids } }, select: { id: true } })).map((b) => b.id);
    const weddingIds = (
      await prisma.wedding.findMany({
        where: { OR: [{ sourceConsultationId: { in: ids } }, { sourceBookingId: { in: bookingIds } }] },
        select: { id: true },
      })
    ).map((w) => w.id);
    const quotes = await prisma.quotation.findMany({ where: { consultationId: { in: ids } }, select: { id: true, advanceInvoiceId: true } });
    const quotationIds = quotes.map((q) => q.id);
    const advanceIds = quotes.map((q) => q.advanceInvoiceId).filter((x): x is string => !!x);

    // Invoices first (Invoice.wedding is SetNull — deleting a wedding first would orphan them). Payments and payment
    // links cascade with their invoice.
    await prisma.commercialAgreement.deleteMany({ where: { quotation: { consultationId: { in: ids } } } });
    await deleteTestInvoices(prisma, {
      OR: [{ clientName: PLANTED_INVOICE_CLIENT }, { weddingId: { in: weddingIds } }, { id: { in: advanceIds } }, { quotationId: { in: quotationIds } }],
    }, { OR: [{ weddingId: { in: weddingIds } }, { quotationId: { in: quotationIds } }] });
    // Vendor payments block deleting their service (RESTRICT) — test rows only, so they go first (a failed run never leaves the database stuck).
    await prisma.vendorPayment.deleteMany({ where: { vendorBooking: { weddingId: { in: weddingIds } } } });
    for (const id of weddingIds) await prisma.wedding.delete({ where: { id } }); // cascades events, vendor bookings, tasks, milestones, logs
    await prisma.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await prisma.confirmation.deleteMany({ where: { quotationId: { in: quotationIds } } }); // PR 8 (lines go with them)
    await prisma.quotation.deleteMany({ where: { consultationId: { in: ids } } });
    await prisma.activityLog.deleteMany({ where: { consultationId: { in: ids } } });
    await prisma.task.deleteMany({ where: { consultationId: { in: ids } } });
    await prisma.consultation.deleteMany({ where: { id: { in: ids } } });
  }

  // An extra billed the proper way (PR #288): asked, priced, Shaadi Shopping approves, the client's approval recorded → its additional
  // invoice (issued at creation). Replaces the retired hand-typed wedding invoice in tests.
  async function additionalInvoice(weddingId: string, lines: { description: string; rate: number; quantity?: number; gstPercent?: number }[], title = 'DBTEST extra') {
    const { changeRequestService } = await import('@/services/changeRequest.service');
    const r = await changeRequestService.create(weddingId, { type: 'EXTRA_SERVICE', title }, null, { byClient: false });
    await changeRequestService.price(weddingId, r.id, { lines: lines.map((l) => ({ quantity: 1, ...l })), affectsVenue: false }, null);
    await changeRequestService.record(weddingId, r.id, { party: 'SHAADI_SHOPPING', decision: 'APPROVED', channel: null, givenBy: null, note: null }, null, { role: 'FOUNDER', name: 'DBTEST staff' });
    const done = await changeRequestService.record(weddingId, r.id, { party: 'CLIENT', decision: 'APPROVED', channel: 'PHONE', givenBy: 'DBTEST bride', note: null }, null, { role: 'FOUNDER', name: 'DBTEST staff' });
    if (!done.invoice) throw new Error('no additional invoice was made');
    return { changeRequest: done, invoice: await prisma.invoice.findUniqueOrThrow({ where: { id: done.invoice.id }, include: { items: true } }) };
  }

  return { runId, consultation, vendors, line, atWedding, sentQuote, acceptedQuote, bookedQuote, payConfirmation, confirmedBooking, additionalInvoice, purge };
}

export type Fixtures = ReturnType<typeof createFixtures>;
