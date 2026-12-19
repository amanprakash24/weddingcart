/// <reference types="bun-types" />
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The guard (18 Dec 2026, founder: "how many times will I correct it — the system must catch the event"). Everything a customer reads
// — quotation messages, the proposal link, receipts, invoices, My Event, guest invitations — names the event they enquired for,
// through lib/customer/eventWords.ts (documentEventWords / eventWords). This test fails when the word "wedding" is typed by hand
// into the text of any of those files. A line that truly must say it (for example an address such as /my-wedding) can carry the
// comment `wording-ok` with the reason.

const CUSTOMER_FACING = [
  'components/proposal',
  'components/customer',
  'app/proposal',
  'app/customer',
  'app/my-wedding',
  'lib/quotation/message.ts',
  'lib/quotation/proposalView.ts',
  'lib/quotation/coupleBooking.ts',
  'lib/guest/invite.ts',
  'lib/invoice/document.ts',
  'lib/planning/ssPlanning.ts',
  'lib/invoice/sellerDetails.ts',
  'lib/print/printWhenReady.ts',
];

function files(path: string): string[] {
  let st;
  try {
    st = statSync(path);
  } catch {
    return [];
  }
  if (st.isDirectory()) return readdirSync(path).flatMap((f) => files(join(path, f)));
  return /\.(ts|tsx)$/.test(path) && !/\.test\.tsx?$/.test(path) ? [path] : [];
}

// The text of a line a person reads: string literals (with ${…} parts removed) and JSX text — not code, not comments.
function readableText(line: string): string[] {
  const code = line.replace(/\/\/.*$/, '');
  const literals = [...code.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2].replace(/\$\{[^}]*\}/g, ' '));
  // JSX text: between tags, and between a tag and a {…} part ("{names}’s wedding as family" was missed until 19 Dec 2026)
  const jsx = [...code.matchAll(/[>}]([^<>{}]+)[<{]/g)].map((m) => m[1]);
  // a lone word ('WEDDING', 'wedding') is a code value — an enum or a key — not a sentence a customer reads
  return [...literals, ...jsx].filter((s) => !/^[@./]|^[a-z-]+\/|\/weddings?\b|my-wedding/.test(s.trim()) && !/^[A-Za-z_]+$/.test(s.trim()));
}

test('no customer-facing text says "wedding" by hand — it comes from the event the customer enquired for', () => {
  const found: string[] = [];
  for (const file of CUSTOMER_FACING.flatMap(files)) {
    readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || line.includes('wording-ok')) return;
      if (readableText(line).some((s) => /\bwedding\b/i.test(s))) found.push(`${file}:${i + 1}: ${t.slice(0, 120)}`);
    });
  }
  expect(found).toEqual([]);
});

test('the guard itself catches a hand-typed "wedding" and lets code and addresses through', () => {
  expect(readableText(`<p>Your wedding is booked</p>`).some((s) => /\bwedding\b/i.test(s))).toBe(true);
  expect(readableText(`<p>You are viewing {names}’s wedding as family{x}</p>`).some((s) => /\bwedding\b/i.test(s))).toBe(true);
  expect(readableText(`const t = \`Total for your wedding\`;`).some((s) => /\bwedding\b/i.test(s))).toBe(true);
  expect(readableText(`const n = \`\${p.wedding.guestCount} guests\`;`).some((s) => /\bwedding\b/i.test(s))).toBe(false);
  expect(readableText(`<a href="/my-wedding">Open</a>`).some((s) => /\bwedding\b/i.test(s))).toBe(false);
  expect(readableText(`if (t === 'WEDDING') return;`).some((s) => /\bwedding\b/i.test(s))).toBe(false);
});
