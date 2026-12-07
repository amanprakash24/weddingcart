// My Wedding → one timeline (Client OS PR 2, 7 Dec 2026). Pure: the couple's functions, the dated steps of the payment plan the
// server worked out (lib/customer/paymentPlan.ts — amounts are shown as given, never recalculated) and their dated to-dos, in one
// list by day. The staff workflow milestones and tasks the page also receives are internal ("Lead Won" …) and are never shown here.
// Payment steps only reach people who may see money: for anyone else the server has already emptied the plan (forRole).
import { functionPlace, timeRangeWords } from '@/lib/customer/whatsNext';

export type TimelineKind = 'function' | 'payment' | 'todo';
export type TimelineTone = 'good' | 'wait' | 'late' | 'plain';

export interface TimelineEntry {
  key: string;
  kind: TimelineKind;
  day: string; // YYYY-MM-DD
  time: string | null; // HH:MM, functions only — orders entries within a day
  title: string;
  detail: string | null;
  status: { words: string; tone: TimelineTone } | null;
  href: string; // where it is managed
  done: boolean; // past functions, paid payments: shown under "Earlier"
}

type Fn = Parameters<typeof functionPlace>[0] & { name: string; type: string; label: string | null };
type Step = { key: string; label: string; amount: number; paid: number; remaining: number; status: string; dueDate: string | null };
type Todo = { id: string; title: string; dueDate: string | null; done: boolean };

const KIND_ORDER: Record<TimelineKind, number> = { function: 0, payment: 1, todo: 2 };

export function buildTimeline(input: {
  today: string;
  functions: readonly Fn[];
  displayName: (f: Fn) => string;
  steps: readonly Step[];
  todos: readonly Todo[];
  amountWords: (n: number) => string;
  plannerWords: string; // "your expert" / "the venue"
}): TimelineEntry[] {
  const { today, amountWords } = input;
  const out: TimelineEntry[] = [];

  for (const f of input.functions) {
    const time = timeRangeWords(f.startTime, f.endTime);
    const place = functionPlace(f);
    out.push({
      key: `fn-${f.id}`,
      kind: 'function',
      day: f.day,
      time: f.startTime,
      title: input.displayName(f),
      detail: [time, place].filter(Boolean).join(' · ') || null,
      status:
        f.confirmation === 'NOT_POSSIBLE' ? { words: 'Cannot be held as planned', tone: 'late' }
        : f.confirmation === 'WAITING' ? { words: `Waiting for ${input.plannerWords} to confirm`, tone: 'wait' }
        : null,
      href: '#functions',
      done: f.day < today,
    });
  }

  for (const s of input.steps) {
    if (!s.dueDate) continue; // the booking amount and an unscheduled balance have no date
    const paid = s.remaining <= 0;
    const late = !paid && s.dueDate < today;
    out.push({
      key: `pay-${s.key}`,
      kind: 'payment',
      day: s.dueDate,
      time: null,
      title: s.label,
      detail: !paid && s.paid > 0 ? `${amountWords(s.amount)} · ${amountWords(s.remaining)} still to pay` : amountWords(s.amount),
      status: paid ? { words: 'Paid', tone: 'good' } : late ? { words: 'Overdue', tone: 'late' } : { words: 'Due', tone: 'wait' },
      href: '#payments',
      done: paid,
    });
  }

  for (const t of input.todos) {
    if (!t.dueDate || t.done) continue; // undated to-dos stay in the checklist; ticked ones are finished
    out.push({
      key: `todo-${t.id}`,
      kind: 'todo',
      day: t.dueDate,
      time: null,
      title: t.title,
      detail: null,
      status: t.dueDate < today ? { words: 'Overdue', tone: 'late' } : null,
      href: '#checklist',
      done: false,
    });
  }

  return out.sort((a, b) => a.day.localeCompare(b.day) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.title.localeCompare(b.title));
}

/** Split for the screen: what is still ahead (today on, plus anything overdue and not done) and what is behind ("Earlier"). */
export function splitTimeline(entries: readonly TimelineEntry[], today: string) {
  const earlier = entries.filter((e) => e.done || (e.day < today && e.status?.tone !== 'late'));
  const ahead = entries.filter((e) => !earlier.includes(e));
  return { ahead, earlier };
}

/** Entries grouped under month headings ("December 2026"), in order. */
export function byMonth(entries: readonly TimelineEntry[]): { month: string; entries: TimelineEntry[] }[] {
  const groups: { month: string; entries: TimelineEntry[] }[] = [];
  for (const e of entries) {
    const month = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${e.day}T00:00:00Z`));
    const last = groups[groups.length - 1];
    if (last?.month === month) last.entries.push(e);
    else groups.push({ month, entries: [e] });
  }
  return groups;
}
