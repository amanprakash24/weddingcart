'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, CreditCard, ListChecks } from 'lucide-react';
import type { ClientPortalEvent } from '@/services/clientPortal.service';
import type { Tasks } from '@/components/customer/WhatsNext';
import { buildTimeline, byMonth, splitTimeline, type TimelineEntry, type TimelineKind, type TimelineTone } from '@/lib/customer/timeline';
import { functionDisplayName } from '@/lib/wedding/coupleFunctions';
import { eventWords } from '@/lib/customer/eventWords';

// My Wedding → one timeline (Client OS PR 2, 7 Dec 2026): functions, payment due dates and dated to-dos in one list by day. Read
// only — each entry links to where it is changed (Functions, Payments, Checklist), so nothing here can drift from those sections.

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const KIND: Record<TimelineKind, { label: string; icon: typeof CalendarDays; dot: string }> = {
  function: { label: 'Functions', icon: CalendarDays, dot: 'bg-[var(--primary)] text-white' },
  payment: { label: 'Payments', icon: CreditCard, dot: 'bg-[#15803D] text-white' },
  todo: { label: 'To-dos', icon: ListChecks, dot: 'bg-white text-[var(--color-primary-text)] border border-[var(--color-primary-border,#DDD6FE)]' },
};
const TONE: Record<TimelineTone, string> = {
  good: 'bg-[#DCF3E5] text-[#14532D]',
  wait: 'bg-[#FEF3C7] text-[#78350F]',
  late: 'bg-[#FEF2F2] text-[#991B1B]',
  plain: 'bg-white/70 text-[#374151]',
};
const FIRST = 8; // entries shown before "Show all" — the next few things, not the whole wedding at once
const dayNum = (ymd: string) => Number(ymd.slice(8, 10));
const weekday = (ymd: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));

export default function WeddingTimeline({ event, tasks, today }: { event: ClientPortalEvent; tasks: Tasks; today: string }) {
  const [show, setShow] = useState<'all' | TimelineKind>('all');
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const all = useMemo(
    () =>
      buildTimeline({
        today,
        functions: event.functions,
        displayName: functionDisplayName,
        steps: event.money.plan.steps,
        todos: Array.isArray(tasks) ? tasks : [],
        amountWords: inr,
        plannerWords: event.business.isShaadiShopping ? 'your expert' : 'the venue',
      }),
    [event, tasks, today],
  );
  const kinds = (['function', 'payment', 'todo'] as const).filter((k) => all.some((e) => e.kind === k));
  const shown = show === 'all' ? all : all.filter((e) => e.kind === show);
  const { ahead, earlier } = splitTimeline(shown, today);
  const folds = ahead.length > FIRST + 2; // never fold away just one or two entries

  return (
    <section id="timeline" aria-labelledby="c-timeline" className="os-glass scroll-mt-4 rounded-[22px] border bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="c-timeline" className="text-[17px] font-bold">Your {eventWords(event.eventType).noun} timeline</h2>
        {kinds.length > 1 && (
          <div role="group" aria-label="Show" className="-mx-1 flex w-full gap-1.5 overflow-x-auto px-1 [scrollbar-width:none] sm:w-auto [&::-webkit-scrollbar]:hidden">
            {(['all', ...kinds] as const).map((k) => (
              <button key={k} type="button" aria-pressed={show === k} onClick={() => { setShow(k); setAllOpen(false); }} className={`min-h-11 shrink-0 rounded-full px-3.5 text-sm font-semibold ${show === k ? 'bg-[var(--primary)] text-white' : 'border border-white/80 bg-white/70 text-[var(--color-text-secondary)]'}`}>
                {k === 'all' ? 'All' : KIND[k].label}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">
        Functions{event.access.canMoney ? ', payment dates' : ''} and to-dos with a date, in order.{tasks === null ? ' Loading your to-dos…' : tasks === 'error' ? ' Your to-dos could not be loaded here.' : ''}
      </p>

      {shown.length === 0 ? (
        <p className="mt-4 text-[15px] text-[var(--color-text-secondary)]">Nothing with a date yet. Add your functions, or give a to-do a date, and it appears here.</p>
      ) : (
        <>
          {earlier.length > 0 && (
            <div className="mt-3">
              <button type="button" aria-expanded={earlierOpen} onClick={() => setEarlierOpen(!earlierOpen)} className="min-h-11 text-sm font-bold text-[var(--color-primary-text)]">
                {earlierOpen ? 'Hide earlier' : `Show earlier (${earlier.length})`}
              </button>
              {earlierOpen && <Months entries={earlier} today={today} faded />}
            </div>
          )}
          {ahead.length > 0 ? <Months entries={allOpen || !folds ? ahead : ahead.slice(0, FIRST)} today={today} /> : <p className="mt-4 text-[15px] text-[var(--color-text-secondary)]">Nothing else is coming up.</p>}
          {folds && (
            <button type="button" aria-expanded={allOpen} onClick={() => setAllOpen(!allOpen)} className="mt-3 min-h-11 rounded-full border border-white/80 bg-white/70 px-4 text-sm font-bold text-[var(--color-primary-text)]">
              {allOpen ? 'Show fewer' : `Show all (${ahead.length})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Months({ entries, today, faded = false }: { entries: TimelineEntry[]; today: string; faded?: boolean }) {
  return (
    <div className={faded ? 'opacity-70' : ''}>
      {byMonth(entries).map((g) => (
        <div key={g.month} className="mt-4">
          <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-text-muted)]">{g.month}</h3>
          <ol className="mt-2 space-y-2">
            {g.entries.map((e, i) => {
              const firstOfDay = i === 0 || g.entries[i - 1].day !== e.day;
              const Icon = KIND[e.kind].icon;
              return (
                <li key={e.key} className="flex gap-3">
                  <div className={`w-11 shrink-0 text-center ${firstOfDay ? '' : 'invisible'}`} aria-hidden={!firstOfDay}>
                    <p className={`os-display text-xl font-semibold leading-none ${e.day === today ? 'text-[var(--color-primary-text)]' : ''}`}>{dayNum(e.day)}</p>
                    <p className="text-[11px] font-semibold uppercase text-[var(--color-text-muted)]">{e.day === today ? 'Today' : weekday(e.day)}</p>
                  </div>
                  <a href={e.href} className="flex min-h-12 min-w-0 flex-1 items-start gap-2.5 rounded-xl border border-white/70 bg-white/55 px-3 py-2.5 hover:bg-white/80">
                    <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${KIND[e.kind].dot}`}><Icon className="h-3.5 w-3.5" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="sr-only">{KIND[e.kind].label.replace(/s$/, '')}: </span>
                      <span className="block break-words font-semibold text-[var(--color-text-primary)]">{e.title}</span>
                      {e.detail && <span className="block break-words text-sm text-[var(--color-text-secondary)]">{e.detail}</span>}
                      {e.status && <span className={`mt-1 inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[e.status.tone]}`}>{e.status.words}</span>}
                    </span>
                  </a>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}
