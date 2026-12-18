// The words for one customer's event (13 Dec 2026, founder: "everywhere I see wedding, but venues and vendors host weddings,
// engagements, birthdays…"). Pure — tested in lib/customer/eventWords.test.ts.
//
// The kind is the event kind it was booked for (Wedding.weddingType: the ids of lib/venue/enquiry.ts EVENT_KINDS). Unknown or
// missing is a wedding, as before. Where the kind is not known yet (the site's menu, the sign-in page) the page is "My Event"
// (founder's choice); once signed in, a wedding's page is "My Wedding", a birthday's "My Birthday", and so on.

import { eventLabel } from '@/lib/venue/enquiry';

export const GENERAL_PAGE_NAME = 'My Event';

export interface EventWords {
  label: string; // "Wedding", "Birthday", "Griha Pravesh (Housewarming)"
  noun: string; // for sentences: "our wedding", "your birthday", "the event"
  isWedding: boolean;
  pageName: string; // "My Wedding", "My Birthday", "My Event"
  dayLabel: string; // "Wedding day", "Birthday", "Event day"
}

// The kinds whose own name reads well as "My …" and "our …".
const OWN_NAME: Record<string, { noun: string; page: string; day: string }> = {
  wedding: { noun: 'wedding', page: 'My Wedding', day: 'Wedding day' },
  engagement: { noun: 'engagement', page: 'My Engagement', day: 'Engagement day' },
  birthday: { noun: 'birthday', page: 'My Birthday', day: 'Birthday' },
  anniversary: { noun: 'anniversary', page: 'My Anniversary', day: 'Anniversary' },
  griha_pravesh: { noun: 'griha pravesh', page: 'My Griha Pravesh', day: 'Griha Pravesh day' },
  janeu: { noun: 'janeu', page: 'My Janeu', day: 'Janeu day' },
};

export function eventWords(kind: string | null | undefined): EventWords {
  const id = kind?.trim().toLowerCase() || 'wedding';
  const known = eventLabel(id) !== 'Wedding' || id === 'wedding' ? id : 'wedding'; // an unknown kind reads as a wedding
  const own = OWN_NAME[known];
  return {
    label: eventLabel(known),
    noun: own?.noun ?? 'event',
    isWedding: known === 'wedding',
    pageName: own?.page ?? GENERAL_PAGE_NAME,
    dayLabel: own?.day ?? 'Event day',
  };
}

// The words for anything the customer reads before or around a booking — quotation messages, the proposal link, receipts and
// invoices (18 Dec 2026, founder: "the system must catch the event and prepare on that"). The kind is what the customer
// enquired for (Enquiry / Consultation eventType, then Wedding.weddingType). Unlike eventWords, an UNKNOWN kind (a plain lead,
// an old record) reads as a neutral "event", never "wedding": nothing customer-facing may assume a wedding.
export function documentEventWords(kind: string | null | undefined): EventWords {
  const id = kind?.trim().toLowerCase() ?? '';
  return eventWords(id && OWN_NAME[id] ? id : id && eventLabel(id) !== 'Wedding' ? id : 'other');
}
