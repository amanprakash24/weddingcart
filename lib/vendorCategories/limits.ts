// How many categories one listing may be found under (vendor registration plan, PR 3, decision 8, 8 Dec 2026).
//
// MAX_CATEGORIES is the one configured value: 4 in total, INCLUDING the primary category. The registration form and the API hold
// every vendor to it. An admin may go past it on a listing, but only with a written reason, which is kept on the category row.

import { REASON_LIMITS } from '@/lib/vendorApplication/status';

export const MAX_CATEGORIES = 4;
export const MAX_ADDITIONAL = MAX_CATEGORIES - 1;

export type CategorySelection =
  | { ok: true; primary: string; additional: string[]; overLimit: boolean; reason: string | null }
  | { ok: false; error: string };

// Checks a primary + "also offer" choice. `known` = the category ids that exist. `adminReason` is only for an admin on a listing.
export function checkCategorySelection(
  input: { primary: string | null | undefined; additional: readonly (string | null | undefined)[] | null | undefined },
  known: ReadonlySet<string>,
  opts: { admin?: boolean; reason?: string | null } = {},
): CategorySelection {
  const primary = (input.primary ?? '').trim();
  if (!primary) return { ok: false, error: 'Please choose your main category.' };
  if (!known.has(primary)) return { ok: false, error: 'That main category does not exist.' };
  const additional = [...new Set((input.additional ?? []).map((c) => (c ?? '').trim()).filter(Boolean))].filter((c) => c !== primary);
  const unknown = additional.find((c) => !known.has(c));
  if (unknown) return { ok: false, error: 'One of the extra categories does not exist.' };

  const total = 1 + additional.length;
  if (total <= MAX_CATEGORIES) return { ok: true, primary, additional, overLimit: false, reason: null };
  if (!opts.admin) return { ok: false, error: `Choose up to ${MAX_CATEGORIES} categories in total, including your main one.` };
  const reason = (opts.reason ?? '').trim();
  if (reason.length < REASON_LIMITS.min) {
    return { ok: false, error: `This listing would have ${total} categories; the limit is ${MAX_CATEGORIES}. Please give a reason to go past it.` };
  }
  if (reason.length > REASON_LIMITS.max) return { ok: false, error: `Please keep the reason under ${REASON_LIMITS.max} characters.` };
  return { ok: true, primary, additional, overLimit: true, reason };
}
