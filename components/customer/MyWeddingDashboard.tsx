'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import PaymentReceipt from '@/components/proposal/PaymentReceipt';
import ClientDocumentPrint, { type PrintableDocument } from '@/components/customer/ClientDocumentPrint';
import MyWeddingPayments from '@/components/customer/MyWeddingPayments';
import CoupleVendors from '@/components/customer/CoupleVendors';
import CoupleFunctions from '@/components/customer/CoupleFunctions';
import type { CustomerReceipt } from '@/lib/payments/customerPayment';
import { signOut } from 'next-auth/react';
import { CalendarClock, CalendarDays, CheckCircle2, CreditCard, FileText, Home, KeyRound, LogOut, MapPin, Phone, ListChecks, ShoppingBag, UserPlus, Users, Wallet, Utensils } from 'lucide-react';
import CoupleChecklist from '@/components/customer/CoupleChecklist';
import CoupleBudget from '@/components/customer/CoupleBudget';
import CoupleFamily from '@/components/customer/CoupleFamily';
import { FAMILY_ROLE_WORDS } from '@/lib/customer/familyAccess';
import type { ClientPortalEvent } from '@/services/clientPortal.service';
import GuestRsvp from '@/components/wedding/workspace/GuestRsvp';
import VivahOsLogo from '@/components/vivah-os/VivahOsLogo';
import ChangeLoginCode from '@/components/customer/ChangeLoginCode';
import OsBackdrop from '@/components/os/OsBackdrop';
import { QuickActions, RecentUpdates, TasksCard, WhatsNextCard, type Tasks } from '@/components/customer/WhatsNext';
import WeddingTimeline from '@/components/customer/WeddingTimeline';
import { BannerLayers, ChangeBackground, type Banner } from '@/components/customer/BannerBackground';
import { QUICK_ADD_EVENT, rsvpSummary, todayInIndia, type QuickAdd } from '@/lib/customer/whatsNext';
import { osFontClasses } from '@/app/fonts/osFonts';
import { eventWords, GENERAL_PAGE_NAME } from '@/lib/customer/eventWords';
import { contactPhone, dateRangeWords, daysToGo, daysToGoWords, rupeesShort, serviceStatus, weddingStatusWords, whatsappTo } from '@/lib/customer/myWedding';
import CoupleFood from '@/components/customer/CoupleFood';
import type { ClientFood } from '@/services/foodMenu.service';
import { printWhenReady } from '@/lib/print/printWhenReady';
import { eventDisplayName } from '@/lib/wedding/eventNames';

// My Wedding — the couple's own dashboard on Vivah OS (design approved 28 Oct 2026: canvas "My Wedding Couple Dashboard").
// Everything shown is the couple's real wedding (services/clientPortal.service.ts), whether Shaadi Shopping or a venue on Vivah OS
// runs it. Desktop: a side menu that stays in place; phone: a bottom tab bar.
// Client OS in the approved liquid glass look (11 Nov 2026): the same theme as Venue OS (.os-theme, app/globals.css).

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const dayWords = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(iso));
const card = 'os-glass rounded-[22px] border bg-white p-5 sm:p-6';
const tone = { good: 'bg-[#DCF3E5] text-[#14532D]', wait: 'bg-[#FEF3C7] text-[#78350F]', off: 'bg-white/70 text-[#374151]' } as const;
const theme = `os-theme ${osFontClasses} relative isolate min-h-screen`;

const MENU = [
  { id: 'overview', label: 'Overview', short: 'Home', icon: Home },
  { id: 'functions', label: 'Functions', short: 'Functions', icon: CalendarDays },
  { id: 'payments', label: 'Payments', short: 'Payments', icon: CreditCard },
  { id: 'vendors', label: 'Vendors', short: 'Vendors', icon: ShoppingBag },
  { id: 'guests', label: 'Guests & RSVP', short: 'Guests', icon: Users },
  { id: 'documents', label: 'Documents', short: 'Docs', icon: FileText },
] as const;

// What is being printed: a payment receipt, an invoice or the accepted quotation (22 Nov 2026).
type Printing = { kind: 'receipt'; receipt: CustomerReceipt } | { kind: 'doc'; doc: PrintableDocument } | null;

function receiptsUpTo(receipts: CustomerReceipt[], upTo: CustomerReceipt): CustomerReceipt[] {
  const i = receipts.findIndex((r) => r.number === upTo.number);
  return i === -1 ? [upTo] : receipts.slice(0, i + 1);
}

const INVOICE_SUBJECT = { ADVANCE: 'Booking amount', BALANCE: 'Balance', OTHER: 'Services', ADDITIONAL: 'Extra you approved' } as const;

function Approvals({ approvals, onDecision }: { approvals: ClientPortalEvent['approvals']; onDecision: (id: string, decision: 'APPROVED' | 'CHANGES_REQUESTED', comment?: string) => Promise<void> }) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = approvals.filter((a) => a.status === 'PENDING_CLIENT' || a.status === 'CHANGES_REQUESTED');
  if (open.length === 0) return <p className="text-sm text-[var(--color-text-muted)]">Nothing is waiting for you right now.</p>;
  const decide = async (id: string, decision: 'APPROVED' | 'CHANGES_REQUESTED') => {
    setSaving(id);
    setError(null);
    try {
      await onDecision(id, decision, notes[id]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setSaving(null);
    }
  };
  return (
    <ul className="space-y-3">
      {open.map((a) => (
        <li key={a.id} className="rounded-2xl border border-white/70 bg-white/60 p-4">
          <p className="font-semibold text-[var(--color-text-primary)]">{a.title}</p>
          {a.description && <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{a.description}</p>}
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            {[a.functionName, a.amount !== null ? inr(a.amount) : null, a.deadline ? `by ${dayWords(a.deadline)}` : null].filter(Boolean).join(' · ')}
          </p>
          <label className="mt-3 block text-xs font-semibold text-[var(--color-text-secondary)]">
            {a.type === 'CHANGE_REQUEST' ? 'Note (needed if you do not approve)' : 'Note (needed if you want changes)'}
            <textarea value={notes[a.id] ?? ''} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} rows={2} className="mt-1 w-full rounded-xl border border-[var(--color-border-default)] bg-white px-3 py-2 text-sm font-normal" />
          </label>
          {a.type === 'CHANGE_REQUEST' && (
            <p className="mt-2 text-xs text-[var(--color-text-secondary)]">An extra or change after booking. Approving adds it as a separate invoice for {a.amount !== null ? inr(a.amount) : 'this amount'}; your booking and what you have paid stay as they are.</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={saving === a.id} onClick={() => decide(a.id, 'APPROVED')} className="min-h-11 rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-white disabled:opacity-50">Approve</button>
            <button type="button" disabled={saving === a.id || !notes[a.id]?.trim()} onClick={() => decide(a.id, 'CHANGES_REQUESTED')} className="os-glass-btn min-h-11 rounded-xl border border-[var(--color-border-default)] bg-white/70 px-4 text-sm font-semibold text-[var(--color-text-primary)] disabled:opacity-40">{a.type === 'CHANGE_REQUEST' ? 'Do not approve' : 'Ask for changes'}</button>
          </div>
        </li>
      ))}
      {error && <li role="alert" className="text-sm text-[#B42318]">{error}</li>}
    </ul>
  );
}

// The couple's own extras and changes after booking (PR #288): what they or their expert asked for, and where each one stands.
type CoupleChange = { id: string; number: string; title: string; status: 'REQUESTED' | 'AWAITING_APPROVALS' | 'INVOICED' | 'REJECTED' | 'WITHDRAWN'; total: number | null; invoiceNumber: string | null; invoiceCancelled: boolean; waitingForYou: boolean; closedReason: string | null };
const CHANGE_STATUS: Record<CoupleChange['status'], string> = {
  REQUESTED: 'With your expert to price',
  AWAITING_APPROVALS: 'Being confirmed — it comes to you to approve',
  INVOICED: 'Approved',
  REJECTED: 'Not going ahead — nothing billed',
  WITHDRAWN: 'Withdrawn — nothing billed',
};
function MyExtras({ weddingId }: { weddingId: string }) {
  const [rows, setRows] = useState<CoupleChange[] | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/customer/weddings/${weddingId}/change-requests`).catch(() => null);
      const body = await res?.json().catch(() => null);
      if (live) setRows(res?.ok && body?.success ? (body.data as CoupleChange[]) : []);
    }, 0);
    return () => { live = false; clearTimeout(t); };
  }, [weddingId]);
  if (!rows || rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 border-t border-[var(--color-border-default)] pt-3">
      <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--color-text-secondary)]">Your extras &amp; changes</h3>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <li key={r.id} className="text-sm leading-snug">
            <span className="font-semibold">{r.title}</span>
            {r.total !== null && <span className="tabular-nums"> · {inr(r.total)}</span>}
            <span className="block text-xs text-[var(--color-text-secondary)]">
              {r.number} · {r.waitingForYou ? 'Waiting for you to approve (above)' : r.status === 'INVOICED' ? (r.invoiceCancelled ? 'Approved, then its invoice was cancelled — nothing to pay for it' : `Approved · invoice ${r.invoiceNumber}`) : CHANGE_STATUS[r.status]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// "Add something or change something" after booking (PR #288). No price from the couple: their expert prices it, everyone it affects
// confirms, and it comes back under "Waiting for you" to approve before anything is billed.
function ExtraRequest({ weddingId }: { weddingId: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  if (state === 'sent') return <p role="status" className="text-sm text-[var(--color-text-secondary)]">Sent. Your expert will price it and ask you to approve it here before anything is billed.</p>;
  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="mt-auto inline-flex min-h-11 items-center self-start text-sm font-bold text-[var(--color-primary-text)]">Add or change something →</button>;
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setState('saving');
        setError(null);
        const res = await fetch(`/api/customer/weddings/${weddingId}/change-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, description: details }) }).catch(() => null);
        const body = await res?.json().catch(() => null);
        if (!res?.ok || !body?.success) {
          setError(body?.error || 'Could not send. Please try again.');
          setState('idle');
          return;
        }
        setState('sent');
      }}
    >
      <label className="text-xs font-semibold text-[var(--color-text-secondary)]">
        What would you like to add or change?
        <input required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 50 more guests at the reception" className="mt-1 min-h-11 w-full rounded-xl border border-[var(--color-border-default)] bg-white px-3 text-sm font-normal" />
      </label>
      <label className="text-xs font-semibold text-[var(--color-text-secondary)]">
        Anything else (optional)
        <textarea value={details} maxLength={2000} onChange={(e) => setDetails(e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-[var(--color-border-default)] bg-white px-3 py-2 text-sm font-normal" />
      </label>
      {error && <p role="alert" className="text-sm text-[#B42318]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={state === 'saving'} className="min-h-11 rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-white disabled:opacity-50">{state === 'saving' ? 'Sending…' : 'Send to my expert'}</button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 px-3 text-sm text-[var(--color-text-secondary)]">Cancel</button>
      </div>
    </form>
  );
}

// The "choose your own code" reminder (29 Oct 2026): shown while the couple still signs in with the code Shaadi Shopping or their
// venue gave them (User.loginCodeGiven). A reminder only — the whole dashboard still works.
function CodeReminder({ onChoose }: { onChoose: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-[18px] border border-[#FCD34D]/70 bg-[#FEF3C7]/85 px-4 py-3 text-[#78350F] backdrop-blur-md">
      <KeyRound className="h-5 w-5 shrink-0" aria-hidden />
      <p className="min-w-0 flex-[1_1_220px] text-sm leading-snug">
        <span className="font-bold">Choose your own login code.</span> You are signing in with the code you were given, so the person who gave it can still use it.
      </p>
      <button type="button" onClick={onChoose} className="min-h-11 shrink-0 rounded-full bg-[var(--primary)] px-4 text-sm font-bold text-white">Choose my own code</button>
    </div>
  );
}

export default function MyWeddingDashboard({ events, phone, codeGiven }: { events: ClientPortalEvent[]; phone: string | null; codeGiven: boolean }) {
  const [remind, setRemind] = useState(codeGiven);
  const [codeOpen, setCodeOpen] = useState(false);
  const chooseCode = () => {
    setCodeOpen(true);
    requestAnimationFrame(() => document.getElementById('sign-in')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  // While the reminder banner is up it is the one prompt; the code box itself only appears when the couple opens it (it used to
  // repeat the same "choose your own code" prompt at the bottom of the page).
  const codeBox = !remind || codeOpen ? <ChangeLoginCode open={codeOpen} onOpenChange={setCodeOpen} onChanged={() => setRemind(false)} /> : null;
  const [printing, setPrinting] = useState<Printing>(null);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const cancel = printWhenReady(); // waits for the logo (19 Dec 2026)
    return () => {
      cancel();
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);
  const [selectedId, setSelectedId] = useState(events[0]?.id ?? '');
  const [approvals, setApprovals] = useState<Record<string, ClientPortalEvent['approvals']>>(() => Object.fromEntries(events.map((e) => [e.id, e.approvals])));
  const router = useRouter();
  const [changesSeen, setChangesSeen] = useState(0); // bumped when the couple decide an extra, so "Your extras & changes" re-reads
  const event = events.find((e) => e.id === selectedId) ?? events[0];
  // 13 Dec 2026: this event's own words — "My Birthday", "our birthday", "Birthday" — and "My Event" before one is known.
  const ev = eventWords(event?.eventType);
  const pageName = event ? ev.pageName : GENERAL_PAGE_NAME;
  // The banner background the couple just changed, until the next page load brings it from the server (7 Dec 2026).
  const [banners, setBanners] = useState<Record<string, Banner>>({});
  // The home screen's to-dos come from the checklist below, which loads them once (Client OS PR 1, 7 Dec 2026).
  const [tasks, setTasks] = useState<Tasks>(null);
  const onTasks = useCallback((items: Exclude<Tasks, null>) => setTasks(items), []);
  const [food, setFood] = useState<ClientFood[]>([]); // the food menus, loaded once by the Food section (2 Jan 2027)
  const quickAdd = (what: QuickAdd) => window.dispatchEvent(new CustomEvent<QuickAdd>(QUICK_ADD_EVENT, { detail: what }));

  const header = (
    <header className="os-glass-bar sticky top-0 z-30 !rounded-none !border-x-0 !border-t-0">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
        <VivahOsLogo size={38} product="CLIENT" />
        <span className="hidden border-l border-[var(--color-border-default)] pl-4 text-xs font-bold uppercase tracking-[0.14em] text-[var(--color-primary-text)] sm:inline">{pageName}</span>
        <span className="flex-1" />
        {event && (
          <a href={whatsappTo(contactPhone(event.business), `Hi, this is about our ${ev.noun} ${event.weddingNumber}.`)} target="_blank" rel="noopener noreferrer" className="hidden min-h-11 items-center rounded-full bg-[#DCF3E5] px-4 text-sm font-bold text-[#14532D] sm:inline-flex">
            WhatsApp {event.business.isShaadiShopping ? 'your expert' : event.business.name}
          </a>
        )}
        <button type="button" onClick={() => signOut({ callbackUrl: '/customer/login' })} aria-label="Sign out" className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-white/80 bg-white/60 text-[var(--color-text-secondary)]">
          <LogOut className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </header>
  );

  if (!event) {
    return (
      <div className={theme}>
        <OsBackdrop />
        {header}
        <main className="mx-auto max-w-xl px-4 py-20 text-center">
          {remind && <div className="mb-8 text-left"><CodeReminder onChoose={chooseCode} /></div>}
          <h1 className="text-3xl font-semibold text-[var(--color-text-primary)]">Your event will appear here</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[var(--color-text-secondary)]">
            We could not find a booked event for {phone ? `+91 ${phone}` : 'this number'} yet. It appears here once your venue or Shaadi Shopping links it to this mobile number.
          </p>
          <a href={whatsappTo('+917646028228', `Hi, I signed in to ${GENERAL_PAGE_NAME} with ${phone ?? 'my number'} but cannot see our event.`)} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex min-h-12 items-center rounded-full bg-[var(--primary)] px-6 font-bold text-white">
            Ask us on WhatsApp
          </a>
          <div className="mt-10 text-left">{codeBox}</div>
        </main>
      </div>
    );
  }

  const decide = async (approvalId: string, decision: 'APPROVED' | 'CHANGES_REQUESTED', comment?: string) => {
    const res = await fetch(`/api/customer/approvals/${approvalId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision, comment }) });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.success) throw new Error(body?.error || 'Could not save. Please try again.');
    setApprovals((cur) => ({ ...cur, [event.id]: (cur[event.id] ?? []).map((a) => (a.id === approvalId ? { ...a, status: decision, clientComment: comment ?? null } : a)) }));
    if ((approvals[event.id] ?? []).some((a) => a.id === approvalId && a.type === 'CHANGE_REQUEST')) {
      // an approved extra is a new invoice: show it (and the extra's new status) now, not on the next visit
      setChangesSeen((n) => n + 1);
      router.refresh();
    }
  };

  const names = eventDisplayName(event.couple, event.clientName, 'Client');
  const days = daysToGo(event.primaryDate);
  const m = event.money;
  const paidPercent = m.agreed > 0 ? Math.min(100, Math.round((m.received / m.agreed) * 100)) : 0;
  const expert = event.business.isShaadiShopping ? event.coordinatorName || 'Shaadi Shopping' : event.business.name;
  const call = contactPhone(event.business);
  const guests = event.guests;
  const { coming, declined, waiting, answeredPct } = rsvpSummary(guests);
  const today = todayInIndia();
  const open = (approvals[event.id] ?? []).filter((a) => a.status === 'PENDING_CLIENT' || a.status === 'CHANGES_REQUESTED');
  // Family access (23 Nov 2026): what this person may see. The server already removed what they may not; this only hides sections.
  const access = event.access;
  const menu = MENU.filter((x) => access.canMoney || (x.id !== 'payments' && x.id !== 'documents'));

  return (
    <div className={`${theme} pb-28 lg:pb-10 print:min-h-0 print:bg-white print:p-0`}>
      <div className="print:hidden"><OsBackdrop /></div>
      <div className="print:hidden">{header}</div>
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-start gap-6 px-4 py-5 sm:px-6 print:hidden">
        {/* Side menu — stays in place while the page scrolls (desktop) */}
        <nav aria-label={pageName} className="os-glass-dark sticky top-20 hidden max-h-[calc(100vh-6rem)] w-[240px] shrink-0 overflow-y-auto rounded-[22px] border border-white/10 bg-[var(--color-bg-inverse)] p-3 lg:block">
          {[
            ...menu.flatMap((x) => (x.id === 'functions' ? [x, { id: 'timeline', label: 'Timeline', short: 'Timeline', icon: CalendarClock }, { id: 'checklist', label: 'Checklist', short: 'Checklist', icon: ListChecks }, ...(food.length ? [{ id: 'food', label: 'Food menu', short: 'Food', icon: Utensils }] : [])] : x.id === 'payments' ? [x, { id: 'budget', label: 'Budget', short: 'Budget', icon: Wallet }] : [x])),
            ...(access.canFamily ? [{ id: 'family', label: 'Family', short: 'Family', icon: UserPlus }] : []),
          ].map(({ id, label, icon: Icon }) => (
            <a key={id} href={`#${id}`} className="flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-[15px] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white">
              <Icon className="h-[18px] w-[18px]" aria-hidden /> {label}
              {id === 'overview' && open.length > 0 && <span className="ml-auto rounded-full bg-[var(--color-accent-pink)] px-2 text-xs font-bold text-[#111827]">{open.length}</span>}
            </a>
          ))}
          <div className="mt-3 border-t border-white/10 pt-3">
            <a href={`tel:${call}`} className="flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-[15px] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white"><Phone className="h-[18px] w-[18px]" aria-hidden /> Call {event.business.isShaadiShopping ? 'your expert' : 'the venue'}</a>
          </div>
        </nav>

        <main id="overview" className="min-w-0 flex-[999_1_640px] space-y-5 scroll-mt-4">
          {remind && <CodeReminder onChoose={chooseCode} />}
          {access.role !== 'OWNER' && (
            <p role="status" className="rounded-[18px] border border-white/70 bg-white/70 px-4 py-3 text-sm text-[var(--color-text-secondary)]">
              You are viewing {names}’s {ev.noun} as family{access.relation ? ` (${access.relation})` : ''} · <b>{FAMILY_ROLE_WORDS[access.role].label}</b> — {FAMILY_ROLE_WORDS[access.role].explains}
            </p>
          )}
          {events.length > 1 && (
            <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              Your weddings
              <select value={event.id} onChange={(e) => { setSelectedId(e.target.value); setTasks(null); setFood([]); }} className="min-h-11 rounded-xl border border-[var(--color-border-default)] bg-white px-3">
                {events.map((e) => <option key={e.id} value={e.id}>{eventWords(e.eventType).label} · {dayWords(e.primaryDate)} · {e.weddingNumber}</option>)}
              </select>
            </label>
          )}

          {/* Banner */}
          <section aria-label={`Your ${ev.noun}`} className="os-glass-dark relative isolate flex min-h-[190px] overflow-hidden sm:min-h-[260px] rounded-[28px] border border-white/15 bg-[var(--color-bg-inverse)]">
            <BannerLayers banner={banners[event.id] ?? event.banner} />
            {/* The couple's own login only (familyAccess 'banner'); the server checks it again */}
            {access.role === 'OWNER' && <ChangeBackground weddingId={event.id} banner={banners[event.id] ?? event.banner} onChange={(b) => setBanners((all) => ({ ...all, [event.id]: b }))} />}
            <div className="relative mt-auto flex max-w-[560px] flex-col gap-2.5 p-6 text-white sm:p-9">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[#4C1D95]">{weddingStatusWords(event.status)}</span>
                <span className="rounded-full border border-white/40 px-3 py-1 text-xs font-bold">{ev.label}</span>
              </div>
              <h1 className="text-[2.2rem] font-semibold leading-tight sm:text-5xl">{names}</h1>
              <p className="text-lg text-white/85">Our {ev.noun}, all in one place</p>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/80">
                <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden />{event.city}</span>
                <span>{dateRangeWords(event.functions.map((f) => f.date), event.primaryDate)}</span>
                {event.guestCount ? <span>{event.guestCount.toLocaleString('en-IN')} guests</span> : null}
              </p>
            </div>
          </section>

          {/* What's next (Client OS PR 1, 7 Dec 2026): the next function, what needs them, and the things they do most */}
          <WhatsNextCard event={event} today={today} approvalsOpen={open.length} tasks={tasks} food={food} onQuickAdd={quickAdd} />
          <QuickActions event={event} onQuickAdd={quickAdd} helpPhone={call} />

          {/* Status strip */}
          <section aria-label="Where things stand" className="os-glass grid grid-cols-2 overflow-hidden rounded-[22px] border bg-white sm:grid-cols-4">
            <div className="border-b border-r border-white/70 p-4 sm:border-b-0"><p className="flex items-center gap-2 text-[15px] font-bold text-[#15803D]"><CheckCircle2 className="h-4 w-4" aria-hidden />{weddingStatusWords(event.status)}</p><p className="mt-0.5 text-xs text-[var(--color-text-muted)]">Event ID {event.weddingNumber}</p></div>
            <div className="border-b border-white/70 p-4 sm:border-b-0 sm:border-r"><p className="text-xs text-[var(--color-text-muted)]">{ev.dayLabel}</p><p className="os-display text-[1.7rem] font-semibold leading-tight">{days > 1 ? <>{days} <span className="text-base font-normal text-[var(--color-text-muted)]">days to go</span></> : daysToGoWords(days)}</p></div>
            {access.canMoney ? <div className="border-r border-white/70 p-4"><p className="text-xs text-[var(--color-text-muted)]">Paid so far</p><p className="text-lg font-bold">{rupeesShort(m.received)} <span className="text-sm font-medium text-[var(--color-text-muted)]">of {rupeesShort(m.agreed)}</span></p></div> : <div className="border-r border-white/70 p-4"><p className="text-xs text-[var(--color-text-muted)]">Functions</p><p className="text-lg font-bold">{event.functions.length}</p></div>}
            <div className="p-4"><p className="text-xs text-[var(--color-text-muted)]">{event.business.isShaadiShopping ? 'Your Shaadi Shopping expert' : 'Your venue'}</p><p className="text-lg font-bold">{expert}</p></div>
          </section>

          {/* To-dos, guests, payments, approvals */}
          <div className="grid gap-4 md:grid-cols-2">
            <TasksCard tasks={tasks} today={today} />
            <section aria-labelledby="c-guests" className={`${card} flex flex-col gap-3`}>
              <h2 id="c-guests" className="flex items-center gap-2 text-[17px] font-bold"><Users className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden />Guests</h2>
              {guests.length === 0 ? (
                <p className="text-sm text-[var(--color-text-secondary)]">{access.canPlan ? 'No guests added yet. Add them below and send each one their own invite link.' : 'No guests added yet.'}</p>
              ) : (
                <>
                  <p><span className="os-display text-[2.2rem] font-semibold leading-none">{guests.length}</span> <span className="text-sm text-[var(--color-text-muted)]">invited · {answeredPct}% answered</span></p>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className={`rounded-xl py-2 ${tone.good}`}><p className="text-lg font-bold">{coming}</p><p className="text-xs">Coming</p></div>
                    <div className={`rounded-xl py-2 ${tone.wait}`}><p className="text-lg font-bold">{waiting}</p><p className="text-xs">Waiting</p></div>
                    <div className={`rounded-xl py-2 ${tone.off}`}><p className="text-lg font-bold">{declined}</p><p className="text-xs">Can&apos;t come</p></div>
                  </div>
                </>
              )}
              <a href="#guests" className="mt-auto inline-flex min-h-11 items-center self-start text-sm font-bold text-[var(--color-primary-text)]">Guests &amp; RSVP →</a>
            </section>

            {access.canMoney && <section aria-labelledby="c-pay" className={`${card} flex flex-col gap-3`}>
              <h2 id="c-pay" className="flex items-center gap-2 text-[17px] font-bold"><CreditCard className="h-5 w-5 text-[#15803D]" aria-hidden />Payments</h2>
              {m.agreed === 0 ? (
                <p className="text-sm text-[var(--color-text-secondary)]">Your payments appear here once your quotation is accepted.</p>
              ) : (
                <>
                  <p><span className="os-display text-[2.2rem] font-semibold leading-none">{rupeesShort(m.agreed)}</span> <span className="text-sm text-[var(--color-text-muted)]">agreed</span></p>
                  <div className="h-2.5 overflow-hidden rounded-full bg-white/70"><div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${paidPercent}%` }} /></div>
                  <p className="flex flex-wrap justify-between gap-x-3 text-sm text-[var(--color-text-secondary)]"><span>Paid {inr(m.received)}</span><span>Balance {inr(m.due)}</span></p>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    {m.plan.next ? <>Next: <b>{inr(m.plan.next.amount)}</b> · {m.plan.next.label}{m.plan.next.dueDate && <> · by {new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${m.plan.next.dueDate}T00:00:00Z`))}</>}</> : m.due > 0 ? 'Booking amount paid. Balance dates from your expert.' : 'Paid in full. Thank you!'}
                  </p>
                </>
              )}
              <a href="#payments" className="mt-auto inline-flex min-h-11 items-center self-start text-sm font-bold text-[var(--color-primary-text)]">Payments &amp; receipts →</a>
            </section>}

            {access.canMoney && <section id="waiting" aria-labelledby="c-wait" className={`${card} flex scroll-mt-4 flex-col gap-3`}>
              <h2 id="c-wait" className="flex items-center gap-2 text-[17px] font-bold"><CheckCircle2 className="h-5 w-5 text-[var(--color-primary-text)]" aria-hidden />Waiting for you</h2>
              <Approvals approvals={approvals[event.id] ?? []} onDecision={decide} />
              <MyExtras key={changesSeen} weddingId={event.id} />
              <ExtraRequest weddingId={event.id} />
            </section>}
          </div>

          <RecentUpdates activity={event.activity} />

          {/* Functions + contact */}
          <div className="flex flex-wrap gap-4">
            {/* Functions: the schedule, and the couple adding / editing their own (22 Nov 2026) */}
            <CoupleFunctions event={event} plannerName={expert} />

            <aside aria-labelledby="c-expert" className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
              <section className="os-glass-dark rounded-[22px] border border-white/10 bg-[var(--color-bg-inverse)] p-5 text-white sm:p-6">
                <h2 id="c-expert" className="text-xs font-bold tracking-[0.16em] text-[#C4B5FD]">{event.business.isShaadiShopping ? 'YOUR SHAADI SHOPPING EXPERT' : 'YOUR VENUE'}</h2>
                <p className="mt-3 text-[1.5rem] font-semibold leading-tight">{expert}</p>
                <p className="text-sm text-[#CBD5E1]">{event.business.isShaadiShopping ? 'Shaadi Shopping, Patna · Mon–Sat, 10am–7pm' : 'Your venue for this event'}</p>
                <div className="mt-4 flex gap-2">
                  <a href={`tel:${call}`} className="flex min-h-11 flex-1 items-center justify-center rounded-xl bg-white font-bold text-[#4C1D95]">Call</a>
                  <a href={whatsappTo(call, `Hi, this is about our ${ev.noun} ${event.weddingNumber}.`)} target="_blank" rel="noopener noreferrer" className="flex min-h-11 flex-1 items-center justify-center rounded-xl border border-white/25 font-bold">WhatsApp</a>
                </div>
              </section>
            </aside>
          </div>

          {/* Food (2 Jan 2027): choose the dishes once the booking is confirmed and the event is a month away */}
          <CoupleFood key={`food-${event.id}`} event={event} onMenus={setFood} />

          {/* One timeline (Client OS PR 2, 7 Dec 2026): functions, payment dates and dated to-dos together, by day */}
          <WeddingTimeline event={event} tasks={tasks} today={today} />

          {/* Checklist (25 Nov 2026): a ready-made list the couple and planning family tick, edit and add to */}
          <CoupleChecklist key={event.id} event={event} onItems={onTasks} />

          {/* Payments: plan, every payment and its receipt, pay by UPI (22 Nov 2026) */}
          {access.canMoney && <MyWeddingPayments event={event} expert={expert} onReceipt={(r) => setPrinting({ kind: 'receipt', receipt: r })} />}

          {/* Budget (25 Nov 2026): the couple's own plan and spending; what is booked with us fills in by itself */}
          {access.canMoney && <CoupleBudget event={event} bookedWith={event.business.isShaadiShopping ? 'Shaadi Shopping' : event.business.name} />}

          {/* Vendors */}
          <CoupleVendors event={event} />

          {/* Guests & RSVP (the existing guest list — step 2 redesigns it) */}
          <section id="guests" aria-labelledby="c-guestlist" className="scroll-mt-4">
            <h2 id="c-guestlist" className="sr-only">Guests and RSVP</h2>
            <GuestRsvp weddingId={event.id} events={event.functions.map((f) => ({ id: f.id, type: f.name, label: f.name, date: f.date }))} initialGuests={event.guests} clientMode readOnly={!access.canPlan} inviteFrom={names} eventType={event.eventType} />
          </section>

          {/* Documents */}
          {/* Family access (23 Nov 2026): the couple adds family members and chooses what each can do */}
          {access.canFamily && <CoupleFamily weddingId={event.id} coupleNames={names} eventKind={event.eventType} />}

          {access.canMoney && <section id="documents" aria-labelledby="c-docs" className={`${card} scroll-mt-4`}>
            <h2 id="c-docs" className="text-[17px] font-bold">Documents</h2>
            {!event.quotation && event.finance.invoices.length === 0 && event.documents.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--color-text-secondary)]">Your quotation, invoices and documents appear here.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {event.quotation && (() => {
                  const q = event.quotation;
                  const doc: PrintableDocument = {
                    title: 'QUOTATION',
                    number: q.number,
                    date: q.acceptedAt,
                    subject: `Accepted quotation${q.revision > 1 ? `, version ${q.revision}` : ''}`,
                    lines: q.lines,
                    subtotal: q.subtotal,
                    discount: q.discount,
                    gstAmount: q.gstAmount,
                    total: q.total,
                    gstin: q.sellerGstin,
                    paid: null,
                    terms: q.terms,
                  };
                  return (
                    <li className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-white/70 bg-white/55 px-3.5 py-2 text-sm">
                      <span><b>Quotation {q.number}</b> · {inr(q.total)} · accepted{q.acceptedAt && <> {dayWords(q.acceptedAt)}</>}</span>
                      <button type="button" onClick={() => setPrinting({ kind: 'doc', doc })} className="inline-flex min-h-11 items-center font-bold text-[var(--color-primary-text)]">View / download</button>
                    </li>
                  );
                })()}
                {event.finance.invoices.map((inv) => {
                  // the whole printed invoice — billed to, booked services, GST split, how to pay (lib/invoice/document.ts)
                  const doc: PrintableDocument = inv.printable;
                  return (
                    <li key={inv.id} className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-white/70 bg-white/55 px-3.5 py-2 text-sm">
                      <span><b>Invoice {inv.number}</b> · {INVOICE_SUBJECT[inv.kind].toLowerCase()} · {inr(inv.total)} · {inv.pending > 0 ? `${inr(inv.pending)} due` : 'paid'}</span>
                      <span className="flex gap-4">
                        {inv.paymentUrl && inv.pending > 0 && <a href={inv.paymentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold text-[var(--color-primary-text)]">Pay</a>}
                        <button type="button" onClick={() => setPrinting({ kind: 'doc', doc })} className="inline-flex min-h-11 items-center font-bold text-[var(--color-primary-text)]">View / download</button>
                      </span>
                      {inv.creditNotes.length > 0 && (
                        <ul className="w-full space-y-1 border-t border-white/70 pt-1.5 text-xs text-[var(--color-text-secondary)]">
                          {inv.creditNotes.map((c) => {
                            const credit: PrintableDocument = { title: 'CREDIT NOTE', number: c.number, date: c.issuedAt, subject: `Credit against invoice ${inv.number}`, lines: [{ description: c.reason, quantity: 1, unitPrice: null, amount: c.amount - c.gstAmount }], subtotal: c.amount - c.gstAmount, discount: 0, gstAmount: c.gstAmount, total: c.amount, gstin: inv.sellerGstin, paid: null, terms: null, against: inv.number };
                            return (
                              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                                <span>Credit note {c.number} · − {inr(c.amount)} · {c.reason}</span>
                                <button type="button" onClick={() => setPrinting({ kind: 'doc', doc: credit })} className="inline-flex min-h-11 items-center font-bold text-[var(--color-primary-text)]">View / download</button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </li>
                  );
                })}
                {event.documents.map((d) => (
                  <li key={d.id}><a href={d.url} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-white/70 bg-white/55 px-3.5 text-sm text-[var(--color-text-primary)]"><span><b>{d.fileName}</b> · {d.category.toLowerCase()}</span><span className="font-bold text-[var(--color-primary-text)]">Open</span></a></li>
                ))}
              </ul>
            )}
          </section>}

          {codeBox}
        </main>
      </div>

      {/* Phone: bottom tabs */}
      <nav aria-label={pageName} className="os-glass-bar fixed inset-x-3 z-40 grid rounded-[28px] px-1 lg:hidden print:hidden" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)', gridTemplateColumns: `repeat(${menu.length}, minmax(0, 1fr))` }}>
        {menu.map(({ id, short, icon: Icon }) => (
          <a key={id} href={`#${id}`} className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[var(--color-text-secondary)]">
            <Icon className="h-[21px] w-[21px]" aria-hidden /><span className="max-w-full truncate">{short}</span>
          </a>
        ))}
      </nav>

      {/* What is being printed (receipt, invoice, quotation) — the only thing on the printed page */}
      {printing?.kind === 'receipt' && (
        <PaymentReceipt
          receipt={printing.receipt}
          issuer={event.issuer}
          coupleName={event.money.billedTo ?? names}
          quotationNumber={event.quotation?.number ?? event.weddingNumber}
          weddingDate={event.primaryDate}
          eventType={event.eventType}
          total={m.agreed}
          history={receiptsUpTo(m.receipts, printing.receipt)}
        />
      )}
      {printing?.kind === 'doc' && <ClientDocumentPrint doc={printing.doc} issuer={event.issuer} coupleName={event.money.billedTo ?? names} weddingNumber={event.weddingNumber} weddingDate={event.primaryDate} eventType={event.eventType} />}
    </div>
  );
}
