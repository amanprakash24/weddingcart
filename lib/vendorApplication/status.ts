import type { ApplicationStatus } from '@/generated/prisma/enums';

// What the team can do with a vendor registration (vendor registration plan, PR 1, 8 Dec 2026). Pure rules, shared by the
// API, the service and the admin screen, so the buttons offered and the changes accepted can never disagree.
//
// - An application is never deleted. "Delete" archives it, with a reason; only the founder can restore it.
// - Reject and Archive need a reason. Request info needs the message that tells the vendor what is missing.
// - Once approved, an application can only be archived: the listing it created is managed from the Vendors screen, and
//   archiving the application never touches that listing.

export const APPLICATION_STATUSES = ['NEW', 'ON_HOLD', 'INFO_NEEDED', 'APPROVED', 'REJECTED', 'ARCHIVED'] as const satisfies readonly ApplicationStatus[];

// The API and the admin screen speak lower case ('new', 'on_hold', …), as they always have.
export function statusFromWire(value: unknown): ApplicationStatus | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  return (APPLICATION_STATUSES as readonly string[]).includes(upper) ? (upper as ApplicationStatus) : null;
}

export const statusToWire = (status: ApplicationStatus) => status.toLowerCase();

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  NEW: 'New',
  ON_HOLD: 'On hold',
  INFO_NEEDED: 'Info requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ARCHIVED: 'Archived',
};

// Where each status may go by an ordinary team action. ARCHIVED leaves only through the founder's Restore (restoreTarget).
const NEXT: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  NEW: ['APPROVED', 'ON_HOLD', 'INFO_NEEDED', 'REJECTED', 'ARCHIVED'],
  ON_HOLD: ['APPROVED', 'NEW', 'INFO_NEEDED', 'REJECTED', 'ARCHIVED'],
  INFO_NEEDED: ['APPROVED', 'NEW', 'ON_HOLD', 'REJECTED', 'ARCHIVED'],
  REJECTED: ['APPROVED', 'NEW', 'ARCHIVED'],
  APPROVED: ['ARCHIVED'],
  ARCHIVED: [],
};

export const allowedNext = (from: ApplicationStatus): readonly ApplicationStatus[] => NEXT[from];

export const REASON_LIMITS = { min: 3, max: 500 } as const;
export const MESSAGE_LIMITS = { min: 10, max: 1000 } as const;

export interface StatusChangeInput {
  to: ApplicationStatus;
  reason?: string | null; // why: needed for Reject and Archive, optional otherwise
  message?: string | null; // Request info only: what the vendor must add
}

export type StatusChangeCheck =
  | { ok: true; to: ApplicationStatus; reason: string | null; message: string | null }
  | { ok: false; error: string };

const clean = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');

export function checkStatusChange(from: ApplicationStatus, input: StatusChangeInput): StatusChangeCheck {
  const { to } = input;
  if (from === to) return { ok: false, error: `This application is already ${STATUS_LABEL[to].toLowerCase()}.` };
  if (from === 'ARCHIVED') return { ok: false, error: 'This application is archived. Only the founder can restore it.' };
  if (!NEXT[from].includes(to)) {
    return from === 'APPROVED'
      ? { ok: false, error: 'An approved application can only be archived. Change the listing from the Vendors screen.' }
      : { ok: false, error: `A ${STATUS_LABEL[from].toLowerCase()} application cannot be moved to ${STATUS_LABEL[to].toLowerCase()}.` };
  }

  const reason = clean(input.reason);
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (reason.length > REASON_LIMITS.max) return { ok: false, error: `Please keep the reason under ${REASON_LIMITS.max} characters.` };
  if ((to === 'REJECTED' || to === 'ARCHIVED') && reason.length < REASON_LIMITS.min) {
    return { ok: false, error: to === 'REJECTED' ? 'Please give a reason for rejecting.' : 'Please give a reason for archiving.' };
  }
  if (to === 'INFO_NEEDED') {
    if (message.length < MESSAGE_LIMITS.min) return { ok: false, error: 'Please write what the vendor needs to add.' };
    if (message.length > MESSAGE_LIMITS.max) return { ok: false, error: `Please keep the message under ${MESSAGE_LIMITS.max} characters.` };
  }
  return { ok: true, to, reason: reason || null, message: to === 'INFO_NEEDED' ? message : null };
}

// The founder's Restore: back to where the application was when it was archived (the last archive in its history). An
// application archived before history existed goes back to New.
export function restoreTarget(archivedFrom: ApplicationStatus | null | undefined): ApplicationStatus {
  return archivedFrom && archivedFrom !== 'ARCHIVED' ? archivedFrom : 'NEW';
}
