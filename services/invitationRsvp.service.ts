// The RSVP form on an event's digital invitation (30 Dec 2026; rules in lib/guest/openRsvp.ts). Everyone gets the same link. The invitation
// is shared only after the confirmation payment, so the event already exists: each reply is saved straight into its guest list.
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { guestPhone, invitationSlug, readOpenRsvp, INVITATION_GUESTS_MAX, type OpenRsvpErrors } from '@/lib/guest/openRsvp';
import { invitedEventIds } from '@/lib/guest/invitations';
import { waNumber } from '@/lib/guest/invite';

const CLOSED = 'Replies for this invitation are closed. Please call the family.';
const select = { id: true, status: true, invitationSlug: true, invitationRsvpOpen: true } as const;
type Row = { status: string; invitationRsvpOpen: boolean };
const takesReplies = (w: Row) => w.invitationRsvpOpen && w.status !== 'CANCELLED';

export const invitationRsvpService = {
  // ---- the invitation page (public): only whether the form is on. Never who replied.
  async state(slug: string): Promise<'OFF' | 'OPEN' | 'CLOSED'> {
    const clean = invitationSlug(slug);
    const w = clean ? await prisma.wedding.findUnique({ where: { invitationSlug: clean }, select }) : null;
    return !w ? 'OFF' : takesReplies(w) ? 'OPEN' : 'CLOSED';
  },

  // A guest is known by their mobile number: answering again changes their answer, and someone the couple already listed gets their
  // answer filled in (their name, side and group stay as the couple wrote them).
  async reply(slug: string, input: Record<string, unknown>): Promise<{ ok: true; coming: boolean } | { ok: false; errors: OpenRsvpErrors }> {
    const read = readOpenRsvp(input);
    if (!read.ok) return read;
    const v = read.value;
    const clean = invitationSlug(slug);
    const w = clean ? await prisma.wedding.findUnique({ where: { invitationSlug: clean }, select }) : null;
    if (!w) throw new NotFoundError('Invitation', slug);
    if (!takesReplies(w)) throw new ConflictError(CLOSED);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "weddings" WHERE "id" = ${w.id} FOR UPDATE`; // two taps wait for each other
      const guests = await tx.guest.findMany({ where: { weddingId: w.id }, select: { id: true, phone: true, invitedAt: true } });
      const listed = guests.find((g) => waNumber(g.phone) === v.phone);
      const answer = { rsvpStatus: v.status, accompanyingGuests: Math.max(0, v.adults - 1), childrenCount: v.children, invitedAt: listed?.invitedAt ?? new Date() }; // they have the invitation, so not "Not invited yet"
      if (!listed && guests.length >= INVITATION_GUESTS_MAX) throw new ConflictError(CLOSED);
      const guest = listed
        ? await tx.guest.update({ where: { id: listed.id }, data: answer, select: { id: true } })
        : await tx.guest.create({ data: { weddingId: w.id, rsvpToken: randomUUID(), name: v.name, phone: guestPhone(v.phone), ...answer }, select: { id: true } });
      // One answer for every function they are invited to, so the count for each function is right too.
      const invitedTo = await tx.guestFunctionResponse.findMany({ where: { guestId: guest.id }, select: { weddingEventId: true } });
      const functions = await tx.weddingEvent.findMany({ where: { weddingId: w.id }, select: { id: true } });
      for (const weddingEventId of invitedEventIds(invitedTo.map((r) => r.weddingEventId), functions.map((f) => f.id))) {
        await tx.guestFunctionResponse.upsert({
          where: { guestId_weddingEventId: { guestId: guest.id, weddingEventId } },
          create: { guestId: guest.id, weddingEventId, status: v.status },
          update: { status: v.status },
        });
      }
    });
    return { ok: true, coming: v.status === 'ATTENDING' };
  },

  // ---- the team, on the event's guest list
  async forEvent(weddingId: string) {
    const w = await prisma.wedding.findUnique({ where: { id: weddingId }, select });
    if (!w) throw new NotFoundError('Wedding', weddingId);
    return { slug: w.invitationSlug, open: takesReplies(w) };
  },

  async turnOn(weddingId: string, typed: unknown) {
    const slug = invitationSlug(typed);
    if (!slug) throw new ValidationError('Paste the invitation’s link, for example www.shaadishopping.com/invitations/asha-ravi');
    const w = await prisma.wedding.findUnique({ where: { id: weddingId }, select });
    if (!w) throw new NotFoundError('Wedding', weddingId);
    if (w.status === 'CANCELLED') throw new ConflictError('This event is cancelled, so its invitation cannot take replies');
    const taken = await prisma.wedding.findUnique({ where: { invitationSlug: slug }, select: { id: true } });
    if (taken && taken.id !== weddingId) throw new ConflictError('That invitation already sends its replies to another event');
    await prisma.wedding.update({ where: { id: weddingId }, data: { invitationSlug: slug, invitationRsvpOpen: true } });
    return await this.forEvent(weddingId);
  },

  async turnOff(weddingId: string) {
    await this.forEvent(weddingId);
    await prisma.wedding.update({ where: { id: weddingId }, data: { invitationRsvpOpen: false } });
    return await this.forEvent(weddingId);
  },
};
