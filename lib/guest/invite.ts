// Inviting guests and following up (7 Dec 2026, "PR B"). Pure. The couple taps WhatsApp on a guest: WhatsApp opens with the
// message and that guest's own RSVP link already written — they only press send. Nothing is sent automatically.
import { partySize, type Party } from '@/lib/guest/party';
import { documentEventWords } from '@/lib/customer/eventWords';

/** A guest's number as WhatsApp wants it (country code, digits only), or null when it is not a usable mobile number. */
export function waNumber(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(d)) return `91${d}`; // 98765 43210
  if (/^0[6-9]\d{9}$/.test(d)) return `91${d.slice(1)}`; // 098765 43210
  if (/^91[6-9]\d{9}$/.test(d)) return d; // +91 98765 43210
  if (d.length >= 11 && d.length <= 15 && !d.startsWith('0') && !d.startsWith('91')) return d; // a number abroad, with its code
  return null;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

// eventType: what is being celebrated (18 Dec 2026) — "our engagement", "our birthday"; unknown = "our event".
export function inviteMessage(i: { guestName: string; from: string | null; link: string; eventType?: string | null }): string {
  return [
    `Hello ${firstName(i.guestName)}!`,
    `We would love you to be with us at our ${documentEventWords(i.eventType).noun}.${i.from ? ` — ${i.from}` : ''}`,
    `Please see the dates and places, and tell us if you can come (and how many are coming with you):`,
    i.link,
  ].join('\n\n');
}

export function reminderMessage(i: { guestName: string; from: string | null; link: string; eventType?: string | null }): string {
  return [
    `Hello ${firstName(i.guestName)}, a gentle reminder${i.from ? ` from ${i.from}` : ''} 🙏`,
    `Please let us know if you can come to our ${documentEventWords(i.eventType).noun} — it takes a minute:`,
    i.link,
  ].join('\n\n');
}

export const whatsappLink = (number: string, message: string) => `https://wa.me/${number}?text=${encodeURIComponent(message)}`;

type Answer = 'PENDING' | 'ATTENDING' | 'NOT_ATTENDING' | 'MAYBE';
type TallyGuest = Party & { rsvpStatus: string; functionResponses: { status: string; weddingEvent: { id: string } }[] };

/** Per function: how many invites said yes (and how many people that is), no, maybe, or have not answered. A guest with no
 *  function rows is invited to every function, and their overall answer counts for each (lib/guest/invitations.ts). */
export function tallyByFunction(events: readonly { id: string }[], guests: readonly TallyGuest[]) {
  return events.map((e) => {
    const t = { eventId: e.id, coming: 0, people: 0, notComing: 0, maybe: 0, waiting: 0 };
    for (const g of guests) {
      const rows = g.functionResponses;
      const row = rows.find((r) => r.weddingEvent.id === e.id);
      if (rows.length && !row) continue; // not invited to this one
      const a = (row ? row.status : g.rsvpStatus) as Answer;
      if (a === 'ATTENDING') { t.coming += 1; t.people += partySize(g); }
      else if (a === 'NOT_ATTENDING') t.notComing += 1;
      else if (a === 'MAYBE') t.maybe += 1;
      else t.waiting += 1;
    }
    return t;
  });
}

/** The guest's overall answer from their per-function answers: yes to any = coming; no to all = not coming. */
export function overallAnswer(answers: readonly Answer[]): Answer {
  if (!answers.length) return 'PENDING';
  if (answers.includes('ATTENDING')) return 'ATTENDING';
  if (answers.includes('MAYBE')) return 'MAYBE';
  if (answers.every((a) => a === 'NOT_ATTENDING')) return 'NOT_ATTENDING';
  return 'PENDING';
}

/** Google Maps search for a function's place, or null when there is nothing to search for. */
export function mapLink(place: { venueName?: string | null; venueAddress?: string | null; city?: string | null }): string | null {
  const q = [place.venueName, place.venueAddress, place.city].map((x) => x?.trim()).filter(Boolean);
  if (!place.venueName?.trim() && !place.venueAddress?.trim()) return null; // a city alone is not a place to go to
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.join(', '))}`;
}
