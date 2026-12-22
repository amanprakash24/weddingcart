'use client';

import { useEffect, useRef, useState } from 'react';
import { Card, CardSkeleton } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import StatusPill, { type PillStatus } from '@/components/ui/StatusPill';
import { PAYMENT_METHODS } from '@/lib/vendor/vendorMoney';
import { VENDOR_JOB_SERVICES, type JobStanding, type VendorJobErrors } from '@/lib/venue/vendorJob';
import type { VendorJobsScreen, VendorJobView, VivahVendorOption } from '@/services/venueVendorJob.service';

// The Vivah OS vendors a venue books for one of its own events (venue → vendor jobs, step 1, 22 Dec 2026): who, for what, what the
// venue pays them, and where each stands. The vendor confirms in their own app — that issues the work order. Shown to people who may
// see the business's money; adding and cancelling need edit_financials (the server checks; this only hides the buttons).

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const heading = 'text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]';

const PILL: Record<JobStanding, PillStatus> = {
  WAITING: 'dateHeld',
  CONFIRMED: 'confirmed',
  DONE_BY_VENDOR: 'info',
  COMPLETED: 'neutral',
  DECLINED: 'overdue',
  CANCELLED: 'neutral',
};

export default function WeddingVendors({ weddingId }: { weddingId: string }) {
  const [screen, setScreen] = useState<VendorJobsScreen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/weddings/${weddingId}/vendors`)
      .then((r) => r.json())
      .then((b) => live && (b.success ? setScreen(b.data) : setError(b.error ?? 'The vendors could not be loaded.')))
      .catch(() => live && setError('Could not connect — please check your connection.'));
    return () => {
      live = false;
    };
  }, [weddingId]);

  if (error) {
    return (
      <section id="vendors" aria-label="Vendors" className="scroll-mt-24 space-y-2">
        <h2 className={heading}>Vendors</h2>
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">{error}</p>
      </section>
    );
  }
  if (!screen) return <CardSkeleton lines={2} />;

  const live = screen.jobs.filter((j) => j.standing !== 'CANCELLED');
  const gone = screen.jobs.filter((j) => j.standing === 'CANCELLED');

  return (
    <section id="vendors" aria-label="Vendors" className="scroll-mt-24 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={heading}>Vendors</h2>
        {screen.canEdit && !adding && (
          <Button variant="outline" className="min-h-11" onClick={() => setAdding(true)}>
            Add a vendor
          </Button>
        )}
      </div>

      {adding && (
        <Card>
          <AddVendorForm
            weddingId={weddingId}
            functions={screen.functions}
            onSaved={(next) => {
              setScreen(next);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </Card>
      )}

      <Card className="space-y-3">
        {live.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">
            No vendors booked for this event yet.{screen.canEdit ? ' Book a photographer, DJ or decorator who is on Vivah OS — they confirm in their own app.' : ''} Outside vendors go in Money → Suppliers, with their bill.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-[var(--color-border-subtle)]">
              {live.map((j) => (
                <JobRow key={j.id} job={j} weddingId={weddingId} onChanged={setScreen} />
              ))}
            </ul>
            <dl className="grid grid-cols-3 gap-2 border-t border-[var(--color-border-subtle)] pt-3 text-center">
              <div>
                <dt className="text-xs text-[var(--color-text-muted)]">To pay vendors</dt>
                <dd className="text-base font-semibold tabular-nums">{inr(screen.totals.cost)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--color-text-muted)]">Paid</dt>
                <dd className="text-base font-semibold tabular-nums">{inr(screen.totals.paid)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--color-text-muted)]">Still owed</dt>
                <dd className="text-base font-semibold tabular-nums">{inr(screen.totals.owed)}</dd>
              </div>
            </dl>
            <p className="text-xs text-[var(--color-text-muted)]">Counted once the vendor confirms. Vendors see only their own job and amount — never your price to the customer.</p>
          </>
        )}
        {gone.length > 0 && (
          <details className="text-sm text-[var(--color-text-secondary)]">
            <summary className="min-h-11 cursor-pointer py-2">{gone.length} cancelled</summary>
            <ul className="space-y-1 pb-1">
              {gone.map((j) => (
                <li key={j.id}>
                  {j.vendor.name} · {j.service}
                  {j.workOrder ? ` · ${j.workOrder.number}` : ''}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </section>
  );
}

type Panel = 'cancel' | 'pay' | 'change' | null;

// One request that answers with the fresh screen (or the sentence to show).
async function post(url: string, body: unknown): Promise<{ data: VendorJobsScreen } | { error: string }> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    const b = await res.json().catch(() => ({}));
    return b.success ? { data: b.data } : { error: b.error ?? 'That did not go through — please try again' };
  } catch {
    return { error: 'No connection — please try again' };
  }
}

const dayWords = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const todayIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

function JobRow({ job, weddingId, onChanged }: { job: VendorJobView; weddingId: string; onChanged: (s: VendorJobsScreen) => void }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const base = `/api/vendor-os/weddings/${weddingId}`;

  async function run(url: string, body: unknown, after?: () => void) {
    setBusy(true);
    setProblem(null);
    const r = await post(url, body);
    setBusy(false);
    if ('error' in r) return setProblem(r.error);
    onChanged(r.data);
    setPanel(null);
    after?.();
  }

  const open = (p: Panel) => {
    setProblem(null);
    setPanel(panel === p ? null : p);
  };

  return (
    <li className="space-y-1.5 py-3 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-[var(--color-text-primary)]">{job.vendor.name}</p>
          <p className="text-sm text-[var(--color-text-secondary)]">
            {[job.service, job.function ? job.function.name : 'Whole event'].join(' · ')}
          </p>
          {job.description && <p className="text-xs text-[var(--color-text-muted)]">{job.description}</p>}
        </div>
        <StatusPill status={PILL[job.standing]}>{job.standingLabel}</StatusPill>
      </div>
      <p className="text-sm tabular-nums text-[var(--color-text-primary)]">
        You pay {job.pay !== null ? inr(job.pay) : '—'}
        {job.gst > 0 && job.taxable !== null ? <span className="text-[var(--color-text-muted)]"> ({inr(job.taxable)} + GST {job.gstRate}% {inr(job.gst)})</span> : null}
        {job.paid > 0 ? ` · paid ${inr(job.paid)}` : ''}
        {job.owed > 0 && job.paid > 0 ? ` · ${inr(job.owed)} left` : ''}
        {job.charge !== null ? <span className="text-[var(--color-text-muted)]"> · you charge {inr(job.charge)}</span> : null}
      </p>
      <p className="flex flex-wrap gap-x-4 text-xs text-[var(--color-text-muted)]">
        {job.workOrder && <span>Work order {job.workOrder.number}</span>}
        {job.invoice && (
          <a href={`/vendor/weddings/${weddingId}/vendor-invoices/${job.invoice.id}`} className="inline-flex min-h-8 items-center font-semibold text-[var(--color-primary-text)] underline underline-offset-2">
            Vendor’s invoice {job.invoice.number}{job.invoice.cancelled ? ' (cancelled)' : ''}
          </a>
        )}
        {job.invoiceWaiting && <span>Invoice waits for the vendor to set their GST rate</span>}
      </p>
      {job.declineReason && <p className="text-sm text-[var(--color-text-secondary)]">“{job.declineReason}” — cancel this and book someone else.</p>}

      {job.changes.length > 0 && (
        <ul className="space-y-0.5 text-xs text-[var(--color-text-secondary)]">
          {job.changes.map((c) => (
            <li key={c.id}>
              <span className="font-semibold">{c.label}</span> {c.amount > 0 ? '+' : '−'}{inr(Math.abs(c.amount))} · {c.note}
            </li>
          ))}
        </ul>
      )}
      {job.payments.length > 0 && <Payments job={job} weddingId={weddingId} onChanged={onChanged} />}

      {(job.canPay || job.canAdjust || job.canCheck || job.canCancel) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {job.canPay && (
            <Button variant={panel === 'pay' ? 'primary' : 'outline'} className="min-h-11" onClick={() => open('pay')}>
              Record a payment
            </Button>
          )}
          {job.canAdjust && (
            <Button variant={panel === 'change' ? 'primary' : 'outline'} className="min-h-11" onClick={() => open('change')}>
              Deduction / Extra
            </Button>
          )}
          {job.canCheck && (
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(`${base}/vendors/${job.id}/check`, {})}>
              {busy && panel === null ? 'Saving…' : 'Work checked'}
            </Button>
          )}
          {job.canCancel && (
            <button type="button" onClick={() => open('cancel')} className="min-h-11 px-2 text-sm text-[var(--color-text-secondary)] underline underline-offset-2">
              Cancel this vendor
            </button>
          )}
        </div>
      )}
      {problem && panel === null && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}

      {panel === 'pay' && <PayForm job={job} busy={busy} problem={problem} onSend={(body) => void run(`${base}/vendors/${job.id}/payments`, body)} onClose={() => setPanel(null)} />}
      {panel === 'change' && <ChangeForm busy={busy} problem={problem} onSend={(body) => void run(`${base}/vendors/${job.id}/changes`, body)} onClose={() => setPanel(null)} />}
      {panel === 'cancel' && <CancelForm busy={busy} problem={problem} onSend={(reason) => void run(`${base}/vendors/${job.id}/cancel`, { reason })} onClose={() => setPanel(null)} />}
    </li>
  );
}

function Payments({ job, weddingId, onChanged }: { job: VendorJobView; weddingId: string; onChanged: (s: VendorJobsScreen) => void }) {
  const [reversing, setReversing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function reverse(id: string) {
    setBusy(true);
    setProblem(null);
    const r = await post(`/api/vendor-os/weddings/${weddingId}/vendor-payments/${id}/reverse`, { reason });
    setBusy(false);
    if ('error' in r) return setProblem(r.error);
    onChanged(r.data);
    setReversing(null);
    setReason('');
  }
  return (
    <ul className="space-y-1 rounded-lg bg-[var(--color-bg-surface-muted)] p-2 text-xs">
      {job.payments.map((p) => (
        <li key={p.id} className="space-y-1">
          <div className={`flex flex-wrap items-center justify-between gap-2 ${p.voided ? 'text-[var(--color-text-muted)] line-through' : 'text-[var(--color-text-secondary)]'}`}>
            <span>
              Paid {inr(p.amount)} · {dayWords(p.paidOn)} · {p.method}
              {p.reference ? ` · ref ${p.reference}` : ''}
            </span>
            {!p.voided && job.canAdjust && reversing !== p.id && (
              <button type="button" onClick={() => setReversing(p.id)} className="min-h-9 px-1 text-[var(--color-text-secondary)] underline underline-offset-2">
                Reverse
              </button>
            )}
          </div>
          {p.voided && p.voidReason && <p className="text-[var(--color-text-muted)]">Reversed: {p.voidReason}</p>}
          {reversing === p.id && (
            <div className="space-y-2">
              <Input label="Why is this entry wrong? (kept on record)" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
              {problem && <p role="alert" className="text-[var(--color-danger-text)]">{problem}</p>}
              <div className="flex gap-2">
                <Button variant="danger" className="min-h-11" disabled={busy} onClick={() => void reverse(p.id)}>{busy ? 'Reversing…' : 'Reverse this payment'}</Button>
                <Button variant="outline" className="min-h-11" onClick={() => setReversing(null)}>Keep it</Button>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function PayForm({ job, busy, problem, onSend, onClose }: { job: VendorJobView; busy: boolean; problem: string | null; onSend: (body: Record<string, string>) => void; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(todayIndia());
  const [method, setMethod] = useState('UPI');
  const [reference, setReference] = useState('');
  const [override, setOverride] = useState('');
  const isFinal = Number(amount.replace(/[,\s₹]/g, '')) === job.owed && job.owed > 0;
  const needsReason = isFinal && !job.verified;
  return (
    <div className="space-y-2 rounded-lg bg-[var(--color-bg-surface-muted)] p-3">
      <p className="text-sm text-[var(--color-text-secondary)]">{inr(job.owed)} left to pay. Pay in parts — each payment is kept with its date.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input label="Amount (₹)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Input label="Paid on" type="date" value={paidOn} max={todayIndia()} onChange={(e) => setPaidOn(e.target.value)} />
        <Select label="How" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m.id, label: m.label }))} />
        <Input label="UTR / reference (optional)" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} />
      </div>
      {needsReason && (
        <Textarea label="This is the final payment and the work is not checked yet. Why pay now? (kept on record)" rows={2} value={override} maxLength={300} onChange={(e) => setOverride(e.target.value)} />
      )}
      {problem && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy} onClick={() => onSend({ amount, paidOn, method, reference, ...(needsReason ? { finalOverrideReason: override } : {}) })}>
          {busy ? 'Saving…' : 'Save payment'}
        </Button>
        <Button variant="outline" className="min-h-11" onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

function ChangeForm({ busy, problem, onSend, onClose }: { busy: boolean; problem: string | null; onSend: (body: Record<string, string>) => void; onClose: () => void }) {
  const [kind, setKind] = useState<'DECREASE' | 'EXTRA_WORK'>('DECREASE');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-2 rounded-lg bg-[var(--color-bg-surface-muted)] p-3">
      <div role="radiogroup" aria-label="Kind of change" className="flex gap-2">
        {([['DECREASE', 'Deduction'], ['EXTRA_WORK', 'Extra']] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)} className={`min-h-11 flex-1 rounded-lg border px-3 text-sm font-semibold ${kind === id ? 'border-[var(--primary)] bg-white text-[var(--color-primary-text)]' : 'border-[var(--color-border-subtle)] text-[var(--color-text-secondary)]'}`}>
            {label}
          </button>
        ))}
      </div>
      <Input label={kind === 'DECREASE' ? 'Amount to deduct (₹)' : 'Extra amount (₹)'} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Textarea label="Note (required — the vendor sees it on their invoice)" rows={2} value={reason} maxLength={300} placeholder={kind === 'DECREASE' ? 'e.g. Arrived 2 hours late' : 'e.g. Extra 2 hours of coverage'} onChange={(e) => setReason(e.target.value)} />
      <p className="text-xs text-[var(--color-text-muted)]">The agreed amount is never edited: this is added as its own line, kept with who wrote it and when. GST is worked out again.</p>
      {problem && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy || reason.trim().length < 3} onClick={() => onSend({ kind, amount, reason })}>
          {busy ? 'Saving…' : kind === 'DECREASE' ? 'Add deduction' : 'Add extra'}
        </Button>
        <Button variant="outline" className="min-h-11" onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

function CancelForm({ busy, problem, onSend, onClose }: { busy: boolean; problem: string | null; onSend: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-2 rounded-lg bg-[var(--color-bg-surface-muted)] p-3">
      <Textarea label="Why? (kept on record; the vendor sees the job is cancelled)" rows={2} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      {problem && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" className="min-h-11" disabled={busy} onClick={() => onSend(reason)}>
          {busy ? 'Cancelling…' : 'Cancel the vendor'}
        </Button>
        <Button variant="outline" className="min-h-11" onClick={onClose}>Keep them</Button>
      </div>
    </div>
  );
}

function AddVendorForm({ weddingId, functions, onSaved, onCancel }: { weddingId: string; functions: { id: string; name: string }[]; onSaved: (s: VendorJobsScreen) => void; onCancel: () => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<VivahVendorOption[] | null>(null);
  const [vendor, setVendor] = useState<VivahVendorOption | null>(null);
  const [weddingEventId, setWeddingEventId] = useState(functions.length === 1 ? functions[0].id : '');
  const [service, setService] = useState('');
  const [otherService, setOtherService] = useState('');
  const [description, setDescription] = useState('');
  const [pay, setPay] = useState('');
  const [charge, setCharge] = useState('');
  const [errors, setErrors] = useState<VendorJobErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (vendor || q.length < 2) return; // nothing to look up; `shown` below hides old results
    const n = ++seq.current;
    const t = setTimeout(() => {
      fetch(`/api/vendor-os/vivah-vendors?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((b) => n === seq.current && setFound(b.success ? b.data : []))
        .catch(() => n === seq.current && setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query, vendor]);

  const shown = vendor || query.trim().length < 2 ? null : found;

  function pick(v: VivahVendorOption) {
    setVendor(v);
    setFound(null);
    setErrors((e) => ({ ...e, vendorId: undefined }));
    // a reasonable first guess for the service, from the vendor's category; the venue can change it
    if (!service) {
      const guess = VENDOR_JOB_SERVICES.find((s) => v.category.toLowerCase().includes(s.toLowerCase().split(' ')[0]));
      if (guess) setService(guess);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/vendor-os/weddings/${weddingId}/vendors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vendorId: vendor?.id ?? '', weddingEventId: weddingEventId || null, service: service === 'Other' ? otherService : service, description, pay, charge }),
      });
      const body = await res.json().catch(() => ({}));
      if (body.success) return onSaved(body.data);
      setErrors(body.fieldErrors ?? {});
      setProblem(body.fieldErrors ? null : (body.error ?? 'That did not go through — please try again'));
    } catch {
      setProblem('No connection — please try again');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4" noValidate>
      <p className="text-base font-semibold text-[var(--color-text-primary)]">Book a vendor for this event</p>

      {vendor ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border-default)] p-3">
          <div className="min-w-0">
            <p className="text-base font-semibold">{vendor.name}</p>
            <p className="text-xs text-[var(--color-text-muted)]">{vendor.category} · {vendor.city}</p>
          </div>
          <button type="button" onClick={() => setVendor(null)} className="min-h-11 px-2 text-sm text-[var(--color-text-secondary)] underline underline-offset-2">
            Change
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <Input label="Vendor" placeholder="Type their name" value={query} onChange={(e) => setQuery(e.target.value)} error={errors.vendorId} helperText="Vendors on Vivah OS. Someone not on it? Add them in Money → Suppliers." autoComplete="off" />
          {shown && shown.length === 0 && <p className="text-sm text-[var(--color-text-secondary)]">No vendor on Vivah OS by that name.</p>}
          {shown && shown.length > 0 && (
            <ul className="divide-y divide-[var(--color-border-subtle)] rounded-lg border border-[var(--color-border-default)]">
              {shown.map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => pick(v)} className="flex min-h-12 w-full flex-col items-start justify-center px-3 py-2 text-left hover:bg-[var(--color-bg-surface-muted)]">
                    <span className="text-base font-medium">{v.name}</span>
                    <span className="text-xs text-[var(--color-text-muted)]">{v.category} · {v.city}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="For"
          value={weddingEventId}
          onChange={(e) => setWeddingEventId(e.target.value)}
          options={[{ value: '', label: 'The whole event' }, ...functions.map((f) => ({ value: f.id, label: f.name }))]}
        />
        <Select label="Service" placeholder="Pick the service" value={service} onChange={(e) => setService(e.target.value)} options={VENDOR_JOB_SERVICES.map((s) => ({ value: s, label: s }))} error={service === 'Other' ? undefined : errors.service} />
      </div>
      {service === 'Other' && <Input label="What is the service?" value={otherService} maxLength={60} onChange={(e) => setOtherService(e.target.value)} error={errors.service} />}
      <Textarea label="What they will do (optional — the vendor sees this)" rows={2} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} error={errors.description} placeholder="Candid + traditional, 2 photographers, 300 edited photos" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="You pay them (₹)" inputMode="numeric" placeholder="25,000" value={pay} onChange={(e) => setPay(e.target.value)} error={errors.pay} helperText="One fixed amount. The vendor sees this." />
        <Input label="You charge your customer (₹, optional)" inputMode="numeric" placeholder="30,000" value={charge} onChange={(e) => setCharge(e.target.value)} error={errors.charge} helperText="Private to you — the vendor never sees it." />
      </div>

      {problem && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={saving}>
          {saving ? 'Sending…' : 'Send to the vendor'}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p className="text-xs text-[var(--color-text-muted)]">The vendor confirms in their Vivah OS app. Their work order is issued when they confirm.</p>
    </form>
  );
}
