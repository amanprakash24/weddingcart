import { prisma } from '@/lib/prisma';
import { ActivityType, type FoodMenu, Prisma } from '@/generated/prisma/client';
import { ConflictError, DuplicateError, NotFoundError, ValidationError } from '@/lib/errors';
import { requiredConfirmation } from '@/lib/commercial/rules';
import { FUNCTION_TYPE_LABELS, type FunctionType } from '@/lib/wedding/functions';
import { agreementInvoicesWhere } from '@/services/agreement.service';
import { checkFoodMenu, cleanPicks, foodStage, lastDateOf, MENU_MAX, missing, offered, opensOn, sectionsOf, teamToDo, type FoodStage, type FoodStatus, type Picks } from '@/lib/food/foodMenu';
import { STANDARD_MENU } from '@/lib/food/standardMenu';
import type { FoodSection } from '@/lib/food/menuScript';
import { eventDisplayName } from '@/lib/wedding/eventNames';
import { budgetCategoryFor } from '@/lib/wedding/coupleBudget';

// The client's food menu (2 Jan 2027). The team or the venue copies a saved menu card onto a booking and sets how many dishes THIS client
// may choose; the client chooses in My Wedding; the team or the venue confirms. Rules: lib/food/foodMenu.ts. Always called inside a
// business's scope: the team as Shaadi Shopping, a venue as itself, a client inside asCoupleWedding. Nothing here touches money.

const indiaDay = (d: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Is the booking confirmed, by the money that is in TODAY (a reversed payment closes the menu again)? The agreement's own 25%; an older
 *  booking without an agreement: 25% of what was invoiced. */
async function isBooked(w: { id: string; quotationIds: string[] }): Promise<boolean> {
  const agreements = w.quotationIds.length
    ? await prisma.commercialAgreement.findMany({ where: { quotationId: { in: w.quotationIds } }, select: { quotationId: true, confirmationId: true, confirmationAmount: true } })
    : [];
  for (const a of agreements) {
    const got = await prisma.payment.aggregate({ where: { status: 'SUCCESS', invoice: agreementInvoicesWhere(a) }, _sum: { amount: true } });
    if (a.confirmationAmount > 0 && (got._sum.amount ?? 0) >= a.confirmationAmount) return true;
  }
  if (agreements.length) return false;
  const invoices = await prisma.invoice.findMany({ where: { weddingId: w.id, cancellation: null }, select: { total: true, payments: { where: { status: 'SUCCESS' }, select: { amount: true } } } });
  const total = invoices.reduce((n, i) => n + i.total, 0);
  return total > 0 && invoices.reduce((n, i) => n + i.payments.reduce((m, p) => m + p.amount, 0), 0) >= requiredConfirmation(total);
}

async function load(weddingId: string) {
  const w = await prisma.wedding.findUnique({
    where: { id: weddingId },
    select: {
      id: true, couple: true, weddingNumber: true, status: true, primaryDate: true, guestCount: true,
      sourceBooking: { select: { quotationId: true } },
      invoices: { where: { quotationId: { not: null } }, select: { quotationId: true } },
      events: { orderBy: { date: 'asc' }, select: { id: true, type: true, label: true, date: true } },
      foodMenus: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!w) throw new NotFoundError('Wedding', weddingId);
  const quotationIds = [...new Set([w.sourceBooking?.quotationId, ...w.invoices.map((i) => i.quotationId)].filter((q): q is string => !!q))];
  return { ...w, quotationIds, booked: w.status !== 'CANCELLED' && (await isBooked({ id: w.id, quotationIds })) };
}
type Loaded = Awaited<ReturnType<typeof load>>;

/** Is food part of what they booked? Decides whether an event with no menu yet shows a Food section at all. */
async function foodIsBooked(w: Loaded): Promise<boolean> {
  if (!w.quotationIds.length) return false;
  const lines = await prisma.quotationItem.findMany({ where: { quotationId: { in: w.quotationIds } }, select: { category: true, description: true, details: true } });
  return lines.some((l) => budgetCategoryFor(l.category) === 'CATERING' || budgetCategoryFor(l.description) === 'CATERING' || /\b(menu|plates?|catering|buffet|veg)\b/i.test(`${l.description} ${l.details ?? ''}`));
}

const nameOf = (e: { type: string; label: string | null }) => e.label || FUNCTION_TYPE_LABELS[e.type as FunctionType] || 'Function';

export interface FoodMenuView {
  id: string;
  version: number;
  functionId: string | null;
  functionName: string | null; // null = the whole event
  eventDay: string;
  stage: FoodStage;
  status: FoodStatus;
  opensOn: string;
  lastDate: string;
  openedEarly: boolean;
  name: string;
  sections: FoodSection[];
  included: string[];
  picks: Picks;
  request: string | null;
  teamNote: string | null;
  changeRequest: string | null;
  sentAt: string | null;
  confirmedAt: string | null;
  toDo: { text: string; urgent: boolean } | null;
}

function view(w: Loaded, m: FoodMenu, today = indiaDay()): FoodMenuView {
  const fn = w.events.find((e) => e.id === m.weddingEventId) ?? null;
  const eventDay = indiaDay(fn?.date ?? w.primaryDate);
  const sections = sectionsOf(m.sections);
  const ready = offered(sections).length > 0;
  const stage = foodStage({ booked: w.booked, today, eventDay, menu: { status: m.status, openedEarly: m.openedEarly, lastDaysBefore: m.lastDaysBefore, ready } });
  const lastDate = lastDateOf(eventDay, m.lastDaysBefore);
  return {
    id: m.id, version: m.version, functionId: fn?.id ?? null, functionName: fn ? nameOf(fn) : null, eventDay, stage, status: m.status,
    opensOn: opensOn(eventDay), lastDate, openedEarly: m.openedEarly, name: m.name, sections, included: m.included, picks: cleanPicks(sections, m.picks),
    request: m.request, teamNote: m.teamNote, changeRequest: m.changeRequest, sentAt: m.sentAt?.toISOString() ?? null, confirmedAt: m.confirmedAt?.toISOString() ?? null,
    toDo: w.status === 'CANCELLED' ? null : teamToDo({ stage, today, lastDate, opens: opensOn(eventDay), hasMenu: true, ready, changeRequest: m.changeRequest }),
  };
}

async function menuOf(weddingId: string, menuId: string) {
  const w = await load(weddingId);
  const m = w.foodMenus.find((x) => x.id === menuId);
  if (!m) throw new NotFoundError('FoodMenu', menuId);
  if (w.status === 'CANCELLED') throw new ConflictError('This event was cancelled');
  return { w, m, v: view(w, m) };
}

/** Write only if the menu is still what this person was looking at. */
async function write(m: FoodMenu, version: unknown, data: Prisma.FoodMenuUncheckedUpdateManyInput) {
  const done = version === m.version ? await prisma.foodMenu.updateMany({ where: { id: m.id, weddingId: m.weddingId, version: m.version }, data: { ...data, version: { increment: 1 } } }) : { count: 0 };
  if (done.count !== 1) throw new ConflictError('This menu was just changed by someone else. Reload the page and try again.');
}

async function log(weddingId: string, summary: string, actorId: string | null) {
  await prisma.activityLog.create({ data: { type: ActivityType.NOTE, summary, weddingId, performedById: actorId } });
}

const text = (v: unknown, max: number = MENU_MAX.request): string | null => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length > max) throw new ValidationError(`Please keep it under ${max} characters`);
  return s || null;
};

function completePicks(sections: FoodSection[], raw: unknown): Picks {
  const picks = cleanPicks(sections, raw);
  const left = missing(offered(sections), picks);
  if (left.length) throw new ValidationError(`Still to choose: ${left.map((l) => `${l.title} (${l.left})`).join(', ')}`);
  return picks;
}

export const foodMenuService = {
  // ---- the team and the venue ----
  async forTeam(weddingId: string) {
    const w = await load(weddingId);
    const day = indiaDay(w.primaryDate);
    const cards = await prisma.foodMenuCard.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, sections: true, included: true } });
    return {
      booked: w.booked,
      cancelled: w.status === 'CANCELLED',
      today: indiaDay(),
      eventDay: day,
      weddingNumber: w.weddingNumber,
      guestCount: w.guestCount,
      foodBooked: w.foodMenus.length > 0 || (await foodIsBooked(w)),
      functions: w.events.map((e) => ({ id: e.id, name: nameOf(e), day: indiaDay(e.date) })),
      menus: w.foodMenus.map((m) => view(w, m)),
      // the standard menu first, unless this business saved its own under that name
      cards: [...(cards.some((c) => c.name === STANDARD_MENU.name) ? [] : [STANDARD_MENU]), ...cards.map((c) => ({ id: c.id, name: c.name, sections: sectionsOf(c.sections), included: c.included }))],
    };
  },

  async save(weddingId: string, raw: Record<string, unknown>, actorId: string | null) {
    const c = checkFoodMenu(raw);
    if (!c.ok) throw new ValidationError(c.error);
    const w = await load(weddingId);
    if (w.status === 'CANCELLED') throw new ConflictError('This event was cancelled');
    const eventId = typeof raw.functionId === 'string' && raw.functionId ? raw.functionId : null;
    const fn = eventId ? w.events.find((e) => e.id === eventId) : null;
    if (eventId && !fn) throw new ValidationError('Choose one of this event’s functions');
    const eventDay = indiaDay(fn?.date ?? w.primaryDate);
    const lastDate = typeof raw.lastDate === 'string' && raw.lastDate ? raw.lastDate : lastDateOf(eventDay);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(lastDate) || Number.isNaN(Date.parse(lastDate))) throw new ValidationError('Choose the last date');
    const lastDaysBefore = daysBetween(lastDate, eventDay);
    if (lastDaysBefore < 0) throw new ValidationError('The last date should be before the event');
    if (lastDaysBefore > 365) throw new ValidationError('The last date is too early');
    const id = typeof raw.id === 'string' ? raw.id : null;
    const existing = id ? w.foodMenus.find((m) => m.id === id) : null;
    if (id && !existing) throw new NotFoundError('FoodMenu', id);
    if (w.foodMenus.some((m) => m.id !== id && m.weddingEventId === eventId)) throw new ConflictError(`${fn ? nameOf(fn) : 'The whole event'} already has a food menu. Change that one instead.`);
    const data = { weddingEventId: eventId, name: c.value.name, sections: c.value.sections as unknown as Prisma.InputJsonValue, included: c.value.included, openedEarly: raw.openedEarly === true, lastDaysBefore };
    if (existing) {
      if (existing.status === 'SENT') throw new ConflictError('The client has sent this menu. Confirm it or ask for a change first.');
      if (existing.status === 'CONFIRMED') throw new ConflictError('This menu is confirmed. Open it again first.');
      await write(existing, raw.version, { ...data, picks: cleanPicks(c.value.sections, existing.picks) });
    } else {
      try {
        await prisma.foodMenu.create({ data: { ...data, weddingId, createdById: actorId } });
      } catch (e) {
        if (e instanceof DuplicateError || (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw new ConflictError('This function already has a food menu. Reload the page.');
        throw e;
      }
      await log(weddingId, `Food menu added${fn ? ` for ${nameOf(fn)}` : ''}`, actorId);
    }
    // The card keeps the dishes only: how many is each client's own.
    if (raw.saveCard === true) {
      const card = { sections: c.value.sections.map((s) => ({ title: s.title, dishes: s.dishes })) as unknown as Prisma.InputJsonValue, included: c.value.included };
      const old = await prisma.foodMenuCard.findFirst({ where: { name: c.value.name }, select: { id: true } });
      if (old) await prisma.foodMenuCard.update({ where: { id: old.id }, data: card });
      else await prisma.foodMenuCard.create({ data: { ...card, name: c.value.name, createdById: actorId } });
    }
    return this.forTeam(weddingId);
  },

  async teamAction(weddingId: string, menuId: string, raw: Record<string, unknown>, actorId: string | null) {
    const { m, v } = await menuOf(weddingId, menuId);
    const forFn = v.functionName ? ` for ${v.functionName}` : '';
    switch (raw.action) {
      case 'confirm': {
        if (m.status !== 'SENT') throw new ConflictError('The client has not sent this menu yet');
        completePicks(v.sections, m.picks);
        await write(m, raw.version, { status: 'CONFIRMED', confirmedAt: new Date(), confirmedById: actorId, teamNote: null, changeRequest: null });
        await log(weddingId, `Food menu${forFn} confirmed`, actorId);
        break;
      }
      case 'ask': {
        if (m.status !== 'SENT' && m.status !== 'CONFIRMED') throw new ConflictError('The client is still choosing');
        const note = text(raw.note);
        if (!note) throw new ValidationError('Write what the client should change');
        await write(m, raw.version, { status: 'CHANGES_ASKED', teamNote: note, changeRequest: null, confirmedAt: null, confirmedById: null });
        await log(weddingId, `A change was asked on the food menu${forFn}`, actorId);
        break;
      }
      case 'keep': {
        if (!m.changeRequest) throw new ConflictError('There is no change to answer');
        await write(m, raw.version, { changeRequest: null });
        break;
      }
      case 'choose': {
        // The client told the team on the phone: the team fills it in for them. Same 25% rule.
        if (!v.sections.length || m.status === 'SENT' || m.status === 'CONFIRMED') throw new ConflictError('This menu is already sent');
        if (v.stage === 'NOT_CONFIRMED') throw new ConflictError('25% is not received yet, so the food menu is locked');
        if (!offered(v.sections).length) throw new ConflictError('Set how many dishes they can choose first');
        await write(m, raw.version, { picks: completePicks(v.sections, raw.picks), request: text(raw.request), status: 'SENT', sentAt: new Date(), sentById: actorId, teamNote: null });
        await log(weddingId, `Food menu${forFn} chosen by the team for the client`, actorId);
        break;
      }
      default:
        throw new ValidationError('Unknown action');
    }
    return this.forTeam(weddingId);
  },

  async remove(weddingId: string, menuId: string, actorId: string | null) {
    const { m, v } = await menuOf(weddingId, menuId);
    if (m.status === 'SENT' || m.status === 'CONFIRMED') throw new ConflictError('The client has already sent this menu, so it cannot be removed. Ask for a change first.');
    await prisma.foodMenu.deleteMany({ where: { id: m.id, weddingId, version: m.version } });
    await log(weddingId, `Food menu${v.functionName ? ` for ${v.functionName}` : ''} removed`, actorId);
    return this.forTeam(weddingId);
  },

  /** Events of the next two months whose food menu needs the team, the nearest first. */
  async due() {
    const now = Date.now();
    const rows = await prisma.wedding.findMany({
      where: { status: { notIn: ['CANCELLED', 'COMPLETED'] }, primaryDate: { gte: new Date(now - 2 * 86_400_000), lte: new Date(now + 62 * 86_400_000) } },
      orderBy: { primaryDate: 'asc' }, take: 60, select: { id: true, sourceBooking: { select: { name: true } } },
    });
    const out: { weddingId: string; number: string; client: string; functionName: string | null; day: string; text: string; urgent: boolean }[] = [];
    for (const r of rows) {
      const w = await load(r.id);
      const base = { weddingId: w.id, number: w.weddingNumber, client: eventDisplayName(w.couple, r.sourceBooking?.name, w.weddingNumber) };
      for (const m of w.foodMenus) {
        const v = view(w, m);
        if (v.toDo) out.push({ ...base, functionName: v.functionName, day: v.eventDay, ...v.toDo });
      }
      if (!w.foodMenus.length && w.booked && (await foodIsBooked(w))) {
        const day = indiaDay(w.primaryDate);
        const todo = teamToDo({ stage: foodStage({ booked: true, today: indiaDay(), eventDay: day, menu: null }), today: indiaDay(), lastDate: lastDateOf(day), opens: opensOn(day), hasMenu: false, ready: false, changeRequest: null });
        if (todo) out.push({ ...base, functionName: null, day, ...todo });
      }
    }
    return out;
  },

  // ---- the client (inside asCoupleWedding) ----
  async forClient(weddingId: string) {
    const w = await load(weddingId);
    if (w.status === 'CANCELLED') return [];
    if (!w.foodMenus.length) {
      if (!(await foodIsBooked(w))) return [];
      const day = indiaDay(w.primaryDate);
      const stage = foodStage({ booked: w.booked, today: indiaDay(), eventDay: day, menu: null });
      return stage === 'OVER' ? [] : [{ id: null, version: 0, functionName: null, eventDay: day, stage, opensOn: opensOn(day), lastDate: lastDateOf(day), sections: [], included: [], picks: {}, request: null, teamNote: null, changeRequest: null, canTakeBack: false }];
    }
    return w.foodMenus
      .map((m) => view(w, m))
      .filter((v) => v.stage !== 'OVER')
      .sort((a, b) => a.eventDay.localeCompare(b.eventDay))
      .map((v) => {
        const shown = v.stage === 'OPEN' || v.stage === 'SENT' || v.stage === 'CONFIRMED'; // a locked menu does not leave the server
        return {
          id: v.id as string | null, version: v.version, functionName: v.functionName, eventDay: v.eventDay, stage: v.stage, opensOn: v.opensOn, lastDate: v.lastDate,
          sections: shown ? offered(v.sections) : [], included: shown ? v.included : [], picks: shown ? v.picks : {}, request: shown ? v.request : null,
          teamNote: v.status === 'CHANGES_ASKED' ? v.teamNote : null, changeRequest: v.changeRequest, canTakeBack: v.stage === 'SENT' && indiaDay() <= v.lastDate,
        };
      });
  },

  async clientAction(weddingId: string, menuId: string, raw: Record<string, unknown>, userId: string) {
    const { m, v } = await menuOf(weddingId, menuId);
    const forFn = v.functionName ? ` for ${v.functionName}` : '';
    switch (raw.action) {
      case 'save':
      case 'send': {
        if (v.stage !== 'OPEN') throw new ConflictError(v.stage === 'LATE' ? 'The last date has passed. Please contact our team to complete your menu.' : v.stage === 'NOT_CONFIRMED' ? 'Your menu selection will open once your booking is confirmed.' : 'Your menu is not open for changes now.');
        const request = text(raw.request);
        if (raw.action === 'save') await write(m, raw.version, { picks: cleanPicks(v.sections, raw.picks), request });
        else {
          await write(m, raw.version, { picks: completePicks(v.sections, raw.picks), request, status: 'SENT', sentAt: new Date(), sentById: userId });
          await log(weddingId, `Food menu${forFn} sent by the client`, userId);
        }
        break;
      }
      case 'take-back': {
        if (v.stage !== 'SENT' || indiaDay() > v.lastDate) throw new ConflictError('This menu can no longer be changed here. Please contact our team.');
        await write(m, raw.version, { status: 'CHOOSING', sentAt: null, sentById: null });
        break;
      }
      case 'ask-change': {
        if (v.stage !== 'CONFIRMED' || indiaDay() > v.eventDay) throw new ConflictError('Your menu is not confirmed yet, so you can change it yourself.');
        const note = text(raw.note);
        if (!note) throw new ValidationError('Write what you would like to change');
        await write(m, raw.version, { changeRequest: note });
        await log(weddingId, `The client asked for a change in the food menu${forFn}`, userId);
        break;
      }
      default:
        throw new ValidationError('Unknown action');
    }
    return this.forClient(weddingId);
  },
};
export type TeamFood = Awaited<ReturnType<typeof foodMenuService.forTeam>>;
export type ClientFood = Awaited<ReturnType<typeof foodMenuService.forClient>>[number];
export type FoodDue = Awaited<ReturnType<typeof foodMenuService.due>>[number];
