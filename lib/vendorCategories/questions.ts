// The short question section for each category (vendor registration plan, PR 6). Pure: shared by the registration form, the API,
// approval, the team's editors, the public pages and the tests.
//
// - Only the chosen categories' sections appear; each asks only what helps a couple decide (the plan's table, 8 Dec).
// - Every question is optional: an unanswered one is shown to the team as "Missing" (completeness marks), never invented.
// - `admin: true` answers (licence numbers) are kept for the team only and never reach a public page.
// - Venues have no section here: their property, spaces and rooms are the venue section (lib/venue/property.ts). Price units,
//   packages and menus are the pricing block (lib/vendorCategories/pricing.ts), so they are not asked twice.

export type QuestionKind = 'multi' | 'single' | 'yesno' | 'number' | 'text';

export interface Question {
  key: string;
  label: string; // the vendor's question, also the public label
  publicLabel?: string; // when the page should read differently
  kind: QuestionKind;
  options?: readonly string[]; // multi / single
  unit?: string; // number: "guests", "hours" …
  max?: number; // number: the largest sensible value; text: the most characters
  admin?: boolean; // the team only: never public
}

const YES_NO = 'yesno' as const;
const n = (key: string, label: string, unit: string, max: number, publicLabel?: string): Question => ({ key, label, kind: 'number', unit, max, publicLabel });
const multi = (key: string, label: string, options: readonly string[], publicLabel?: string): Question => ({ key, label, kind: 'multi', options, publicLabel });
const single = (key: string, label: string, options: readonly string[], publicLabel?: string): Question => ({ key, label, kind: 'single', options, publicLabel });
const yes = (key: string, label: string, publicLabel?: string): Question => ({ key, label, kind: YES_NO, publicLabel });
const text = (key: string, label: string, max = 160, admin = false, publicLabel?: string): Question => ({ key, label, kind: 'text', max, admin, publicLabel });

const RETAIL: Question[] = [
  single('mode', 'Do customers rent or buy?', ['Rent', 'Buy', 'Both'], 'Rent or buy'),
  yes('customOrders', 'Do you take custom orders?', 'Custom orders'),
  yes('fittings', 'Are fittings or alterations included?', 'Fittings included'),
  n('deliveryDays', 'Usual delivery time', 'days', 365, 'Delivery time'),
  text('storeArea', 'Store area or market (no full address needed)', 120, false, 'Store'),
];

const ORDERS: Question[] = [
  multi('products', 'What do you make?', ['Boxes', 'Baskets', 'Trays', 'Cards', 'Digital invites', 'Return gifts', 'Custom items']),
  n('minOrder', 'Minimum order', 'pieces', 100_000, 'Minimum order'),
  yes('customisation', 'Do you customise (names, colours, themes)?', 'Customisation'),
  n('deliveryDays', 'Usual delivery time', 'days', 365, 'Delivery time'),
  text('deliveryArea', 'Where do you deliver?', 120, false, 'Delivers to'),
];

export const QUESTIONS: Record<string, readonly Question[]> = {
  catering: [
    multi('cuisines', 'Cuisines you cook', ['North Indian', 'Bihari', 'South Indian', 'Chinese', 'Continental', 'Mughlai', 'Bengali', 'Rajasthani', 'Street food']),
    multi('diet', 'Food you serve', ['Veg', 'Non-veg', 'Jain', 'Satvik (no onion, no garlic)'], 'Food'),
    n('minGuests', 'Minimum guests', 'guests', 100_000, 'Minimum guests'),
    n('maxGuests', 'Maximum guests', 'guests', 100_000, 'Up to'),
    multi('serviceStyle', 'How you serve', ['Buffet', 'Live counters', 'Sit-down', 'Packed meals'], 'Service style'),
    yes('staffCrockery', 'Are serving staff and crockery included?', 'Staff and crockery included'),
  ],
  accommodation: [
    n('totalRooms', 'Total rooms', 'rooms', 10_000, 'Rooms'),
    text('checkInOut', 'Check-in and check-out times', 80, false, 'Check-in / check-out'),
    single('roomCharge', 'Are rooms complimentary or charged?', ['Complimentary', 'Charged', 'Some of each'], 'Rooms are'),
    text('rules', 'Booking rules (advance, ID, cancellation)', 200, false, 'Booking rules'),
  ],
  decorator: [
    multi('types', 'Decoration you do', ['Stage', 'Mandap', 'Haldi / mehndi set-up', 'Floral', 'Entrance', 'Lighting', 'Car decoration', 'Theme decor']),
    text('themes', 'Themes you are known for', 160, false, 'Themes'),
    n('setupHours', 'Set-up time needed', 'hours', 72, 'Set-up time'),
    text('cities', 'Cities you serve', 120, false, 'Serves'),
  ],
  'photo-video': [
    multi('services', 'What you cover', ['Photography', 'Cinematography', 'Pre-wedding shoot', 'Drone', 'Candid', 'Live streaming']),
    n('albumPages', 'Album pages included', 'pages', 1_000, 'Album'),
    yes('reels', 'Do you deliver reels or a teaser?', 'Reels / teaser'),
    n('deliveryDays', 'Final delivery time', 'days', 365, 'Delivery time'),
    n('teamSize', 'Team size on the day', 'people', 100, 'Team on the day'),
  ],
  makeup: [
    multi('services', 'What you offer', ['Bridal makeup', 'Party makeup', 'Family makeup', 'Hair styling', 'Saree / dupatta draping', 'Airbrush']),
    yes('travel', 'Do you travel to the venue?', 'Travels to the venue'),
    yes('trial', 'Do you offer a trial?', 'Trial available'),
    text('brands', 'Brands you use', 160, false, 'Brands'),
  ],
  mehndi: [
    multi('services', 'Who you apply for', ['Bride', 'Groom', 'Guests'], 'Mehndi for'),
    multi('styles', 'Design styles', ['Traditional', 'Arabic', 'Indo-Arabic', 'Portrait / figure', 'Minimal']),
    n('artists', 'Artists in your team', 'artists', 200, 'Artists'),
    yes('organic', 'Do you use natural (chemical-free) mehndi?', 'Natural mehndi'),
  ],
  band: [
    multi('bandType', 'Band type', ['Brass band', 'Dhol', 'Shehnai', 'Live band', 'Nagin / tasha']),
    n('members', 'Members', 'members', 500, 'Members'),
    n('hours', 'Hours included', 'hours', 24, 'Hours included'),
    yes('ghodi', 'Can you arrange a ghodi or baggi?', 'Ghodi / baggi arranged'),
  ],
  dj: [
    n('soundWatts', 'Sound system', 'watts', 1_000_000, 'Sound'),
    yes('lights', 'Lights included?', 'Lights included'),
    yes('danceFloor', 'Dance floor available?', 'Dance floor'),
    n('hours', 'Hours included', 'hours', 24, 'Hours included'),
    yes('emcee', 'Can you provide an emcee / anchor?', 'Emcee'),
  ],
  'bridal-jewellery': RETAIL,
  'bridal-lehenga': RETAIL,
  sherwani: RETAIL,
  gifts: ORDERS,
  trousseau: ORDERS,
  invitations: ORDERS,
  hospitality: [
    multi('services', 'Services', ['Guest welcome desk', 'Room coordination', 'Baraat welcome', 'Ushering', 'Guest pick-up coordination']),
    n('staff', 'Staff you can send', 'people', 1_000, 'Staff'),
  ],
  planning: [
    multi('services', 'Services', ['Full planning', 'Day-of coordination', 'Vendor management', 'Destination weddings', 'Budget planning']),
    n('weddingsPerYear', 'Weddings handled a year', 'weddings', 10_000, 'Weddings a year'),
    n('teamSize', 'Team size', 'people', 1_000, 'Team'),
  ],
  transport: [
    multi('vehicles', 'Vehicles', ['Luxury cars', 'Sedans', 'SUVs', 'Tempo travellers', 'Buses', 'Vintage cars']),
    n('fleet', 'Vehicles in your fleet', 'vehicles', 10_000, 'Fleet'),
    yes('driver', 'Driver included?', 'With driver'),
    yes('outstation', 'Outstation trips?', 'Outstation'),
  ],
  legal: [
    multi('services', 'Services', ['Marriage registration', 'Court marriage', 'Affidavits', 'Name change']),
    n('turnaroundDays', 'Usual turnaround', 'days', 365, 'Turnaround'),
    text('documents', 'Documents couples need to bring', 200, false, 'Documents needed'),
  ],
  astro: [
    multi('services', 'Services', ['Kundli matching', 'Muhurat', 'Wedding puja', 'Griha pravesh', 'Havan']),
    multi('languages', 'Languages', ['Hindi', 'Sanskrit', 'Maithili', 'Bhojpuri', 'English', 'Bengali']),
    yes('travel', 'Do you travel for ceremonies?', 'Travels for ceremonies'),
  ],
  sfx: [
    multi('effects', 'Effects', ['Cold pyro', 'Smoke / fog', 'Confetti', 'Sparklers', 'Bubbles', 'CO2 jets']),
    yes('indoorSafe', 'Are your effects safe indoors?', 'Indoor-safe'),
    yes('operator', 'Operator included?', 'Operator included'),
  ],
  security: [
    multi('staff', 'Staff', ['Guards', 'Bouncers', 'Women guards', 'Valet']),
    yes('uniform', 'Uniformed?', 'Uniformed'),
    n('hours', 'Hours in a shift', 'hours', 24, 'Shift'),
    text('licence', 'Security agency licence number', 60, true),
  ],
};

export const questionsFor = (slug: string): readonly Question[] => QUESTIONS[slug] ?? [];

export type Answer = string | string[] | number | boolean;
export type Answers = Record<string, Answer>;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

// Keeps only this category's questions, each in its own shape. An empty answer is left out (shown as Missing), never filled in.
export function checkAnswers(slug: string, name: string, input: unknown): Result<Answers | null> {
  const qs = questionsFor(slug);
  if (input === null || input === undefined) return { ok: true, value: null };
  if (typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: `Please check your answers for ${name}.` };
  const raw = input as Record<string, unknown>;
  const out: Answers = {};
  for (const q of qs) {
    const v = raw[q.key];
    if (v === null || v === undefined || v === '') continue;
    const bad = { ok: false as const, error: `Please check "${q.label}" for ${name}.` };
    switch (q.kind) {
      case 'multi': {
        if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !q.options!.includes(x))) return bad;
        const picked = q.options!.filter((o) => v.includes(o));
        if (picked.length) out[q.key] = picked;
        break;
      }
      case 'single':
        if (typeof v !== 'string' || !q.options!.includes(v)) return bad;
        out[q.key] = v;
        break;
      case 'yesno':
        if (typeof v !== 'boolean') return bad;
        out[q.key] = v;
        break;
      case 'number': {
        const num = typeof v === 'string' ? Number(v.replace(/,/g, '')) : v;
        if (typeof num !== 'number' || !Number.isInteger(num) || num < 0 || num > (q.max ?? 1_000_000)) return bad;
        out[q.key] = num;
        break;
      }
      case 'text': {
        if (typeof v !== 'string') return bad;
        const t = clean(v);
        if (t.length > (q.max ?? 160)) return { ok: false, error: `"${q.label}" for ${name} is too long.` };
        if (t) out[q.key] = t;
        break;
      }
    }
  }
  // Minimum above maximum is a typing mistake.
  if (typeof out.minGuests === 'number' && typeof out.maxGuests === 'number' && out.minGuests > out.maxGuests) {
    return { ok: false, error: `For ${name}, the minimum guests is more than the maximum.` };
  }
  return { ok: true, value: Object.keys(out).length ? out : null };
}

// Stored answers read back safely (a row edited by hand, or an older question set): unknown keys and wrong shapes are dropped.
export function readAnswers(slug: string, stored: unknown): Answers {
  const r = checkAnswers(slug, '', stored);
  if (r.ok) return r.value ?? {};
  // One bad value should not hide the rest: check each on its own.
  const out: Answers = {};
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
      const one = checkAnswers(slug, '', { [k]: v });
      if (one.ok && one.value) Object.assign(out, one.value);
    }
  }
  return out;
}

// The team's completeness marks: each question answered or missing.
export function completeness(slug: string, stored: unknown): { answered: number; total: number; missing: string[] } {
  const qs = questionsFor(slug);
  const a = readAnswers(slug, stored);
  const missing = qs.filter((q) => a[q.key] === undefined).map((q) => q.label);
  return { answered: qs.length - missing.length, total: qs.length, missing };
}

const fmt = (n: number) => n.toLocaleString('en-IN');

// One answer as a line for people (the team's review, the public page).
export function answerText(q: Question, v: Answer): string {
  if (q.kind === 'yesno') return v ? 'Yes' : 'No';
  if (q.kind === 'number') return `${fmt(v as number)} ${q.unit ?? ''}`.trim();
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

// What a couple reads: only the answered, public questions. A "No" is shown only where it helps (e.g. "Outstation: No").
export function publicDetails(slug: string, stored: unknown): { label: string; value: string }[] {
  const a = readAnswers(slug, stored);
  return questionsFor(slug)
    .filter((q) => !q.admin && a[q.key] !== undefined)
    .map((q) => ({ label: q.publicLabel ?? q.label, value: answerText(q, a[q.key]) }));
}
