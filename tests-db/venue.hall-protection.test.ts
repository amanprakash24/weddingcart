/// <reference types="bun-types" />
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { runAsSystem, runInScope, type Scope } from '@/lib/ownership/scope';
import { dbDescribe, loadApp, type App } from './helpers/app';
import { createFixtures, type Fixtures } from './helpers/fixtures';
import { deleteTestInvoices } from './helpers/invoices';

// The founder's checklist (8 Dec 2026), on a real database through the real services:
// 1. a quoted, held or booked hall (or one a wedding's function is placed in) is never deleted and never loses its records: the
//    app takes it out of use, and the database itself refuses the delete;
// 2. two halls are booked independently: two weddings on the same date and shift, one per hall, both go through;
// 3. a hall renamed twice: every date — on the calendar, the enquiry and the couple's own link — keeps the exact name it was booked
//    under, and stays on the same hall;
// 6. the existing-venue tool never duplicates room types (any case), and a room type left off is taken out of use, not deleted.
dbDescribe('hall protection, two halls on one date, renames, room types (real database)', () => {
  let app: App;
  let fx: Fixtures;
  let enquiries: typeof import('@/services/venueEnquiry.service').venueEnquiryService;
  let quotes: typeof import('@/services/venueQuotation.service').venueQuotationService;
  let spaces: typeof import('@/services/venueSpace.service').venueSpaceService;
  let proposalService: typeof import('@/services/proposal.service').proposalService;
  let property: typeof import('@/services/venueProperty.service').venuePropertyService;
  let scopeForProposalToken: typeof import('@/lib/quotation/proposalEntry').scopeForProposalToken;
  let scope: Extract<Scope, { kind: 'BUSINESS' }>;
  let user = '';
  let vendorId = '';
  let n = 0;
  const weddingIds: string[] = [];

  const inV = <T>(fn: () => Promise<T>) => runInScope(scope, fn);
  const sys = <T>(fn: () => Promise<T>) => runAsSystem('test', fn);
  const outcome = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
  const later = (days: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + days * 86_400_000));

  async function addHall(name: string) {
    const r = await inV(() => spaces.add({ name }));
    if ('errors' in r) throw new Error(JSON.stringify(r.errors));
    return r.spaces.find((s) => s.name === name)!.id;
  }
  // A couple with a sent quotation and `hall` chosen for date / shift (a "quoted" hall). Returns enquiry, slot and link token.
  async function couple(hall: string, date: string, shift: 'DAY' | 'NIGHT' | 'FULL_DAY' = 'NIGHT') {
    n += 1;
    const enquiryId = ((await inV(() => enquiries.create({ name: `DBTEST Protect Couple ${n}`, phone: `9${String(810000000 + n).slice(0, 9)}`, weddingDate: date, guestCount: '200', channel: 'PHONE' }, user))) as { id: string }).id;
    await inV(() => quotes.save(enquiryId, { items: [{ description: 'Hall hire', quantity: '1', unitPrice: '100000' }], validUntil: later(10) }, user));
    const sent = await inV(() => quotes.send(enquiryId, user));
    const res = await inV(() => spaces.reserve(enquiryId, { spaceId: hall, date, shift }, user));
    if ('errors' in res) throw new Error(JSON.stringify(res.errors));
    return { enquiryId, slotId: res.slots[0].id, token: sent.linkPath!.slice('/proposal/'.length) };
  }
  const accept = async (token: string) => runInScope(await scopeForProposalToken(token), () => proposalService.accept(token));
  const slotsOf = (hall: string) => sys(() => app.prisma.venueSlot.findMany({ where: { spaceId: hall }, orderBy: { id: 'asc' } }));
  const hallRow = (hall: string) => sys(() => app.prisma.venueSpace.findUnique({ where: { id: hall } }));

  beforeAll(async () => {
    app = await loadApp();
    fx = createFixtures(app);
    await fx.purge();
    enquiries = (await import('@/services/venueEnquiry.service')).venueEnquiryService;
    quotes = (await import('@/services/venueQuotation.service')).venueQuotationService;
    spaces = (await import('@/services/venueSpace.service')).venueSpaceService;
    proposalService = (await import('@/services/proposal.service')).proposalService;
    property = (await import('@/services/venueProperty.service')).venuePropertyService;
    scopeForProposalToken = (await import('@/lib/quotation/proposalEntry')).scopeForProposalToken;
    const [{ id: anyVendorId }] = await fx.vendors(1);
    const { categoryId } = await app.prisma.vendor.findUniqueOrThrow({ where: { id: anyVendorId }, select: { categoryId: true } });
    const v = await app.prisma.vendor.create({ data: { slug: `dbtest-protect-${fx.runId}`, name: `DBTEST Protect Venue ${fx.runId}`, categoryId, city: 'Patna', priceMin: 1, priceMax: 2, image: 'https://example.test/a.jpg', images: ['https://example.test/a.jpg'], description: 'x' } });
    vendorId = v.id;
    const u = await app.prisma.user.create({ data: { phone: `95100${fx.runId.replace(/\D/g, '').padEnd(5, '0').slice(0, 5)}`, roles: { create: { role: 'VENDOR' } } } });
    user = u.id;
    await app.prisma.vendorProfile.create({ data: { userId: u.id, vendorId: v.id } });
    const businessSvc = (await import('@/services/venueBusiness.service')).venueBusinessService;
    scope = (await businessSvc.scopeForVendorLogin(user))!;
  });

  afterAll(async () => {
    if (!app) return;
    const id = scope?.businessId;
    await sys(async () => {
      if (weddingIds.length) await app.prisma.wedding.deleteMany({ where: { id: { in: weddingIds } } });
      if (id) {
        await app.prisma.commercialAgreement.deleteMany({ where: { businessId: id } });
        await deleteTestInvoices(app.prisma, { businessId: id }); // issued invoices can never be deleted outside test clean-up
        await app.prisma.wedding.deleteMany({ where: { businessId: id } });
        await app.prisma.booking.deleteMany({ where: { businessId: id } });
        await app.prisma.quotation.deleteMany({ where: { businessId: id } });
        await app.prisma.activityLog.deleteMany({ where: { consultation: { businessId: id } } });
        await app.prisma.task.deleteMany({ where: { consultation: { businessId: id } } });
        await app.prisma.consultation.deleteMany({ where: { businessId: id } });
        await app.prisma.businessClient.deleteMany({ where: { businessId: id } });
        await app.prisma.businessMember.deleteMany({ where: { businessId: id } });
        await app.prisma.business.deleteMany({ where: { id } }); // the business goes first, so its halls may go with it
      }
    });
    await app.prisma.vendorProfile.deleteMany({ where: { userId: user } });
    await app.prisma.userRole.deleteMany({ where: { userId: user } });
    await app.prisma.user.deleteMany({ where: { id: user } });
    if (vendorId) await app.prisma.vendor.deleteMany({ where: { id: vendorId } });
    if (fx) await fx.purge();
  });

  test('1. a quoted, a held, a booked hall and one holding a wedding function: Remove keeps each and every record; the database refuses a delete; an unused hall is deleted', async () => {
    const quotedHall = await addHall('DBTEST Quoted Hall');
    const heldHall = await addHall('DBTEST Held Hall');
    const bookedHall = await addHall('DBTEST Booked Hall');
    const functionHall = await addHall('DBTEST Function Hall');
    const unusedHall = await addHall('DBTEST Unused Hall');

    await couple(quotedHall, later(40));
    const held = await couple(heldHall, later(41));
    await inV(() => spaces.hold(held.enquiryId, held.slotId, { days: 7 }, user));
    const booked = await couple(bookedHall, later(42));
    await accept(booked.token);
    const wedding = await sys(() => app.prisma.wedding.create({ data: { weddingNumber: `WED-DBTEST-${fx.runId}`, source: 'CRM', primaryDate: new Date(), city: 'Patna', businessId: scope.businessId } }));
    weddingIds.push(wedding.id);
    const event = await sys(() => app.prisma.weddingEvent.create({ data: { weddingId: wedding.id, type: 'RECEPTION', date: new Date(), city: 'Patna', venueSpaceId: functionHall } }));

    for (const hall of [quotedHall, heldHall, bookedHall, functionHall]) {
      const before = await slotsOf(hall);
      await inV(() => spaces.remove(hall));
      const row = await hallRow(hall);
      expect(row).not.toBeNull(); // kept …
      expect(row!.active).toBe(false); // … only taken out of use
      expect(await slotsOf(hall)).toEqual(before); // every booking, hold and quoted date untouched, on the same hall
      // Straight in the database: refused.
      expect((await outcome(sys(() => app.prisma.venueSpace.delete({ where: { id: hall } }))))?.message).toContain('take it out of use');
    }
    expect((await sys(() => app.prisma.weddingEvent.findUniqueOrThrow({ where: { id: event.id } }))).venueSpaceId).toBe(functionHall);
    expect((await sys(() => app.prisma.booking.findFirst({ where: { consultationId: booked.enquiryId } })))).not.toBeNull();
    // Nothing points at the unused hall: it is deleted.
    await inV(() => spaces.remove(unusedHall));
    expect(await hallRow(unusedHall)).toBeNull();
  });

  test('2. two halls, one date, one shift: two separate weddings both book; neither blocks the other; a third couple on a taken hall is refused', async () => {
    const lawn = await addHall('DBTEST Lawn');
    const ballroom = await addHall('DBTEST Ballroom');
    const day = later(50);
    const a = await couple(lawn, day, 'NIGHT');
    const b = await couple(ballroom, day, 'NIGHT');
    await accept(a.token);
    await accept(b.token);
    const bookings = await sys(() => app.prisma.booking.findMany({ where: { consultationId: { in: [a.enquiryId, b.enquiryId] } } }));
    expect(bookings).toHaveLength(2);
    const cal = await inV(() => spaces.calendar({ gte: new Date(`${day}T00:00:00Z`), lt: new Date(new Date(`${day}T00:00:00Z`).getTime() + 86_400_000) })); // slot dates are plain dates
    const mine = cal.slots.filter((s) => s.spaceId === lawn || s.spaceId === ballroom);
    expect(mine.map((s) => s.spaceId).sort()).toEqual([lawn, ballroom].sort());
    // A third couple for the lawn that night cannot accept: the lawn is booked.
    const c = await couple(lawn, day, 'NIGHT').catch((e: Error) => e);
    if (!(c instanceof Error)) expect((await outcome(accept(c.token)))?.message).toBeTruthy();
    expect(await sys(() => app.prisma.booking.count({ where: { consultationId: { in: [a.enquiryId, b.enquiryId] } } }))).toBe(2);
  });

  test('3. a booked hall renamed twice: the calendar, the enquiry and the couple’s link keep the exact name it was booked under; the booking stays on the hall', async () => {
    const hall = await addHall('DBTEST Sapphire Hall');
    const first = await couple(hall, later(60));
    await accept(first.token);
    await inV(() => spaces.update(hall, { name: 'DBTEST Emerald Hall' }));
    const second = await couple(hall, later(61));
    await accept(second.token);
    await inV(() => spaces.update(hall, { name: 'DBTEST Ruby Hall' }));

    const range = { gte: new Date(Date.now() + 55 * 86_400_000), lt: new Date(Date.now() + 65 * 86_400_000) };
    const cal = (await inV(() => spaces.calendar(range))).slots.filter((s) => s.spaceId === hall);
    expect(cal.map((s) => s.bookedAs ?? null)).toEqual(['DBTEST Sapphire Hall', 'DBTEST Emerald Hall']);
    const onEnquiry = (await inV(() => spaces.forEnquiry(first.enquiryId))) as unknown as { slots: { bookedAs?: string | null }[] };
    expect(onEnquiry.slots[0].bookedAs).toBe('DBTEST Sapphire Hall');
    const link = JSON.stringify(await inV(() => spaces.forProposal(second.enquiryId)));
    expect(link).toContain('DBTEST Emerald Hall');
    expect((await slotsOf(hall)).length).toBe(2);
    const names = await sys(() => app.prisma.venueSpaceName.findMany({ where: { spaceId: hall }, orderBy: { validFrom: 'asc' } }));
    expect(names.map((r) => r.name)).toEqual(['DBTEST Sapphire Hall', 'DBTEST Emerald Hall', 'DBTEST Ruby Hall']);
  });

  test('6. the existing-venue tool and room types: matched in any case, never duplicated, saved twice the same; one left off goes out of use, not deleted', async () => {
    const venue = (rooms: { name: string; count: number }[]) => ({
      property: { propertyType: 'BANQUET_ROOMS' },
      spaces: [{ name: 'DBTEST Tool Hall', kind: 'HALL', seatedCapacity: 200 }],
      rooms: rooms.map((r) => ({ ...r, audience: 'WEDDING_GUESTS', complimentary: true, complimentaryCount: 1 })),
    });
    const roomRows = () => sys(() => app.prisma.venueRoomType.findMany({ where: { businessId: scope.businessId }, orderBy: { sortOrder: 'asc' }, select: { name: true, count: true, active: true } }));
    await property.save(vendorId, venue([{ name: 'DBTEST Deluxe Room', count: 10 }, { name: 'DBTEST Suite', count: 2 }]) as never);
    await property.save(vendorId, venue([{ name: 'dbtest deluxe room', count: 12 }, { name: 'DBTEST Suite', count: 2 }]) as never);
    await property.save(vendorId, venue([{ name: 'dbtest deluxe room', count: 12 }, { name: 'DBTEST Suite', count: 2 }]) as never);
    expect(await roomRows()).toEqual([
      { name: 'DBTEST Deluxe Room', count: 12, active: true },
      { name: 'DBTEST Suite', count: 2, active: true },
    ]);
    // The same room type twice in one save is refused, and nothing changes.
    expect((await outcome(property.save(vendorId, venue([{ name: 'DBTEST Suite', count: 2 }, { name: ' dbtest  suite ', count: 3 }]) as never)))?.message).toContain('Two room types');
    // Left off → out of use, still there.
    await property.save(vendorId, venue([{ name: 'DBTEST Deluxe Room', count: 12 }]) as never);
    expect(await roomRows()).toEqual([
      { name: 'DBTEST Deluxe Room', count: 12, active: true },
      { name: 'DBTEST Suite', count: 2, active: false },
    ]);
    // Halls the same: one row, never duplicated by the tool.
    expect(await sys(() => app.prisma.venueSpace.count({ where: { businessId: scope.businessId, name: { equals: 'DBTEST Tool Hall', mode: 'insensitive' } } }))).toBe(1);
  });
});
