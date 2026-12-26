// Checks on everything the drafting agent writes, before a draft reaches the founder (27 Dec 2026). The founder's rules:
// no venue or vendor named; no prices; nothing invented (testimonials, booking counts, statistics, partnerships,
// features we do not have); never call Shaadi Shopping a "marketplace"; and nothing that reads like AI.

const AI_TELLS = [
  'elevate', 'unlock', 'dream wedding awaits', 'look no further', 'seamless', 'curated', 'in today\'s fast-paced', 'game-changer', 'game changer',
  'embark', 'journey of a lifetime', 'tapestry', 'delve', 'unforgettable experience', 'next level', 'revolutionize', 'revolutionise',
  'one-stop', 'one stop', 'say goodbye to', 'whether you\'re', 'picture-perfect',
];
const BANNED = ['marketplace', 'testimonial', 'our client said', 'happy clients', 'happy couples', 'guaranteed', '100%'];

export type CopyProblem = string;

function count(re: RegExp, s: string) {
  return (s.match(re) ?? []).length;
}

/** Problems with one piece of text (caption, slide line…). `names` = our listed venue and vendor names. */
export function checkCopy(text: string, names: string[]): CopyProblem[] {
  const t = text.toLowerCase();
  const out: CopyProblem[] = [];
  for (const w of BANNED) if (t.includes(w)) out.push(`uses "${w}"`);
  for (const w of AI_TELLS) if (t.includes(w)) out.push(`sounds machine-written ("${w}")`);
  if (/₹|\brs\.?\s?\d|\binr\b|\d+\s?(lakh|lac|k)\b|per plate|\/plate/i.test(text)) out.push('mentions a price');
  if (/\b\d[\d,]*\+?\s*(weddings|couples|clients|venues|vendors|events|families|bookings)\b/i.test(text)) out.push('states a number of weddings/clients we cannot back up');
  if (count(/—/g, text) > 1) out.push('too many long dashes');
  if (count(/\p{Extended_Pictographic}/gu, text) > 4) out.push('too many emojis');
  for (const n of names) {
    const name = n.trim();
    if (name.length >= 5 && new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) out.push(`names "${name}"`);
  }
  return [...new Set(out)];
}

/** Every text field of a plan, checked together. */
export function checkPlan(texts: string[], names: string[]): CopyProblem[] {
  return [...new Set(texts.flatMap((t) => checkCopy(t, names)))];
}
