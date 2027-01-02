'use client';

import { AlertCircle, CalendarDays, CalendarPlus, CheckCircle2, ChevronRight, Clock, CreditCard, LifeBuoy, ListChecks, MapPin, Plus, UserPlus } from 'lucide-react';
import type { ClientPortalEvent } from '@/services/clientPortal.service';
import type { ClientFood } from '@/services/foodMenu.service';
import type { ChecklistItemView } from '@/services/coupleChecklistBudget.service';
import { functionPlace, groupUpdates, needsYou, unmatchedClaimsToRaise, nextFunction, taskSummary, timeRangeWords, whenWords, type QuickAdd } from '@/lib/customer/whatsNext';
import { functionDisplayName } from '@/lib/wedding/coupleFunctions';
import { whatsappTo } from '@/lib/customer/myWedding';
import { eventWords } from '@/lib/customer/eventWords';

// My Wedding home: "What's next?" (Client OS PR 1, 7 Dec 2026). Answers two questions first: what is happening next, and does
// anything need me? Everything comes from what the page already has — the payment plan the server worked out, the functions, the
// open approvals and this same checklist — so no figure here can disagree with Payments or Checklist. Money lines only exist for
// people who may see money: for anyone else the server has already emptied them (services/clientPortal.service.ts forRole).

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const ymdWords = (ymd: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
const shortDay = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
const card = 'os-glass rounded-[22px] border bg-white p-5 sm:p-6';

export type Tasks = ChecklistItemView[] | null | 'error';

export function WhatsNextCard({ event, today, approvalsOpen, tasks, food, onQuickAdd }: { event: ClientPortalEvent; today: string; approvalsOpen: number; tasks: Tasks; food: readonly ClientFood[]; onQuickAdd: (what: QuickAdd) => void }) {
  const canPlan = event.access.canPlan && event.status !== 'CANCELLED' && event.status !== 'COMPLETED';
  const next = nextFunction(event.functions, today);
  const summary = Array.isArray(tasks) ? taskSummary(tasks, today) : null;
  const items = needsYou({
    today,
    approvalsOpen,
    overdueTasks: summary?.overdue ?? 0,
    next: event.money.plan.next,
    rejectedClaims: unmatchedClaimsToRaise(event.money.claims, event.money.receipts),
    functions: event.functions,
    canPlan,
    food: event.access.role === 'OWNER' ? food.filter((f) => f.stage === 'OPEN') : [],
    amountWords: inr,
    dayWords: shortDay,
  });
  const place = next ? functionPlace(next) : null;
  const time = next ? timeRangeWords(next.startTime, next.endTime) : null;

  return (
    <section aria-labelledby="c-next" className={`${card} grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]`}>
      <div className="min-w-0">
        <h2 id="c-next" className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-primary-text)]">What&apos;s next</h2>
        {next ? (
          <div className="mt-2">
            <p className="text-sm font-semibold text-[var(--color-text-muted)]">{whenWords(next.day, today)}</p>
            <p className="os-display text-[1.75rem] font-semibold leading-tight text-[var(--color-text-primary)]">{functionDisplayName(next)}</p>
            <ul className="mt-2 space-y-1.5 text-[15px] text-[var(--color-text-secondary)]">
              <li className="flex items-start gap-2"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{ymdWords(next.day)}</li>
              <li className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{time ?? 'Time not set yet'}</li>
              <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 break-words">{place ?? 'Place not set yet'}</span></li>
            </ul>
            {next.confirmation === 'WAITING' && <p className="mt-2 inline-flex rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-bold text-[#78350F]">Waiting for {event.business.isShaadiShopping ? 'your expert' : 'the venue'} to confirm</p>}
            <a href="#functions" className="mt-2 flex min-h-11 items-center text-sm font-bold text-[var(--color-primary-text)]">All functions →</a>
          </div>
        ) : (
          <div className="mt-2">
            <p className="text-[15px] text-[var(--color-text-secondary)]">No functions coming up.</p>
            {canPlan && (
              <button type="button" onClick={() => onQuickAdd('function')} className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--primary)] px-4 text-sm font-bold text-white">
                <CalendarPlus className="h-4 w-4" aria-hidden />Add a function
              </button>
            )}
          </div>
        )}
      </div>

      <div className="min-w-0 md:border-l md:border-white/70 md:pl-5">
        <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-primary-text)]">Needs you</h2>
        {items.length === 0 ? (
          <p className="mt-3 flex items-center gap-2 text-[15px] font-semibold text-[#15803D]"><CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />Nothing needs you right now.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {items.map((i) => (
              <li key={i.key}>
                <a href={i.href} className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2 text-[15px] font-semibold ${i.urgent ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]' : 'border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]'}`}>
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">{i.text}</span>
                  <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function QuickActions({ event, onQuickAdd, helpPhone }: { event: ClientPortalEvent; onQuickAdd: (what: QuickAdd) => void; helpPhone: string }) {
  const canPlan = event.access.canPlan && event.status !== 'CANCELLED' && event.status !== 'COMPLETED';
  const chip = 'os-glass-btn inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-white/80 bg-white/70 px-4 text-sm font-bold text-[var(--color-text-primary)]';
  return (
    <nav aria-label="Quick actions" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible sm:px-0">
      {canPlan && <button type="button" onClick={() => onQuickAdd('task')} className={chip}><Plus className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden />Add a to-do</button>}
      {canPlan && <button type="button" onClick={() => onQuickAdd('function')} className={chip}><CalendarPlus className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden />Add a function</button>}
      {canPlan && <button type="button" onClick={() => onQuickAdd('guest')} className={chip}><UserPlus className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden />Invite a guest</button>}
      {event.access.canMoney && <a href="#payments" className={chip}><CreditCard className="h-4 w-4 text-[#15803D]" aria-hidden />Payments</a>}
      <a href={whatsappTo(helpPhone, `Hi, I need help with our ${eventWords(event.eventType).noun} ${event.weddingNumber}.`)} target="_blank" rel="noopener noreferrer" className={chip}><LifeBuoy className="h-4 w-4 text-[var(--color-primary-text)]" aria-hidden />Ask for help</a>
    </nav>
  );
}

export function TasksCard({ tasks, today }: { tasks: Tasks; today: string }) {
  const s = Array.isArray(tasks) ? taskSummary(tasks, today) : null;
  return (
    <section aria-labelledby="c-tasks" className={`${card} flex flex-col gap-3`}>
      <h2 id="c-tasks" className="flex items-center gap-2 text-[17px] font-bold"><ListChecks className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden />To-dos</h2>
      {tasks === null ? (
        <p className="text-sm text-[var(--color-text-muted)]" aria-busy="true">Loading your to-dos…</p>
      ) : tasks === 'error' || !s ? (
        <p className="text-sm text-[var(--color-text-secondary)]">Your to-dos could not be loaded here. They are in your checklist below.</p>
      ) : s.overdue + s.thisWeek === 0 ? (
        <p className="text-sm text-[var(--color-text-secondary)]">{s.total === 0 ? 'No to-dos yet.' : `Nothing due this week · ${s.done} of ${s.total} done`}</p>
      ) : (
        <>
          <p className="flex flex-wrap gap-1.5 text-xs font-bold">
            {s.overdue > 0 && <span className="rounded-full bg-[#FEF2F2] px-2.5 py-1 text-[#991B1B]">{s.overdue} overdue</span>}
            {s.thisWeek > 0 && <span className="rounded-full bg-[#FFFBEB] px-2.5 py-1 text-[#78350F]">{s.thisWeek} this week</span>}
            <span className="rounded-full bg-white/70 px-2.5 py-1 text-[#374151]">{s.done} of {s.total} done</span>
          </p>
          <ul className="space-y-1.5 text-sm">
            {s.first.map((t) => (
              <li key={t.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words text-[var(--color-text-primary)]">{t.title}</span>
                {t.dueDate && <span className={`shrink-0 text-xs font-semibold ${t.dueDate < today ? 'text-[#B42318]' : 'text-[var(--color-text-muted)]'}`}>{shortDay(t.dueDate)}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      <a href="#checklist" className="mt-auto inline-flex min-h-11 items-center self-start text-sm font-bold text-[var(--color-primary-text)]">Checklist →</a>
    </section>
  );
}

export function RecentUpdates({ activity }: { activity: ClientPortalEvent['activity'] }) {
  if (activity.length === 0) return null;
  const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  const updates = groupUpdates(activity, when);
  return (
    <section aria-labelledby="c-updates" className={card}>
      <h2 id="c-updates" className="text-[17px] font-bold">Recent updates</h2>
      <ul className="mt-3 divide-y divide-white/70">
        {updates.map((a) => (
          <li key={a.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 text-[var(--color-text-primary)]">{a.summary}{a.times > 1 && <span className="text-[var(--color-text-muted)]"> × {a.times}</span>}</span>
            <span className="shrink-0 text-xs text-[var(--color-text-muted)]">{when(a.createdAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
