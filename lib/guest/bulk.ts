// Adding many guests at once (7 Dec 2026, "PR A"). Pure. Two ways in: lines pasted from anywhere (Excel, a phone note, a
// WhatsApp message a relative typed) and contacts picked from the phone. Each becomes a name and an optional number; anything
// already on the list (same mobile, or same name when there is no number) is marked so it is not added twice.
import { waNumber } from '@/lib/guest/invite';

export const BULK_MAX = 300; // guests in one go — a big family list, still one quick request

export type BulkRow = { key: string; name: string; phone: string | null; duplicate: 'list' | 'batch' | null };
export type Skipped = { line: string; reason: string };

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
// A phone number inside a line: 10 to 13 digits, with spaces, dashes, dots, brackets or a leading + between them.
const PHONE = /(\+?\d[\d\s\-.()]{8,18}\d)/;

/** One pasted line → a name and a number. "1. Ramesh Sharma - 98765 43210", "Ramesh Sharma, +91 98765-43210", "98765 43210 Asha". */
export function parseLine(line: string): { name: string; phone: string | null } | Skipped {
  const raw = clean(line);
  if (!raw) return { line, reason: 'empty' };
  const m = raw.match(PHONE);
  let phone: string | null = null;
  let rest = raw;
  if (m) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 13) {
      phone = m[1].trim();
      rest = raw.replace(m[1], ' ');
    }
  }
  const name = clean(
    rest
      .replace(/^\s*\d{1,3}\s*[.)\]:-]\s+/, '') // "1. " "12) " numbering
      .replace(/[,;|\t:]+/g, ' ')
      .replace(/\s[-–—]\s/g, ' ')
      .replace(/^[-–—•*\s]+|[-–—•*\s]+$/g, ''),
  );
  if (!name || !/\p{L}/u.test(name)) return { line, reason: phone ? 'no name' : 'no name or number' };
  return { name: name.slice(0, 200), phone };
}

const isSkipped = (x: unknown): x is Skipped => !!x && typeof x === 'object' && 'reason' in x;

function keyOf(name: string, phone: string | null) {
  const n = waNumber(phone);
  return n ? `p:${n}` : `n:${name.toLowerCase()}`;
}

/** Names and numbers (from pasting or the phone's contacts) → rows to show before adding, with duplicates marked. */
export function toRows(items: readonly { name: string; phone: string | null }[], existing: readonly { name: string; phone: string | null }[]): BulkRow[] {
  const onList = new Set(existing.map((g) => keyOf(clean(g.name), g.phone)));
  const seen = new Set<string>();
  return items.map((it, i) => {
    const name = clean(it.name).slice(0, 200);
    const phone = it.phone ? clean(it.phone) : null;
    const key = keyOf(name, phone);
    const duplicate = onList.has(key) ? 'list' : seen.has(key) ? 'batch' : null;
    seen.add(key);
    return { key: `${i}-${key}`, name, phone, duplicate };
  });
}

/** Pasted text → rows to show, plus the lines that could not be read (with why). */
export function parsePasted(text: string, existing: readonly { name: string; phone: string | null }[]) {
  const parsed = text.split(/\r?\n/).map(parseLine);
  const skipped = parsed.filter(isSkipped).filter((s) => s.reason !== 'empty');
  const items = parsed.filter((p): p is { name: string; phone: string | null } => !isSkipped(p));
  return { rows: toRows(items, existing), skipped };
}

/** What the phone's contact picker returns → names and numbers (first name and first number of each contact). */
export function fromContacts(contacts: readonly { name?: string[]; tel?: string[] }[]): { name: string; phone: string | null }[] {
  return contacts
    .map((c) => ({ name: clean(c.name?.find((n) => n?.trim()) ?? ''), phone: c.tel?.find((t) => t?.trim())?.trim() ?? null }))
    .filter((c) => c.name || c.phone)
    .map((c) => ({ name: c.name || (c.phone as string), phone: c.phone }));
}
