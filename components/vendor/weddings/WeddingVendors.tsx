'use client';

import { useEffect, useRef, useState } from 'react';
import { Card, CardSkeleton } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import StatusPill, { type PillStatus } from '@/components/ui/StatusPill';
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
      <section aria-label="Vendors" className="space-y-2">
        <h2 className={heading}>Vendors</h2>
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">{error}</p>
      </section>
    );
  }
  if (!screen) return <CardSkeleton lines={2} />;

  const live = screen.jobs.filter((j) => j.standing !== 'CANCELLED');
  const gone = screen.jobs.filter((j) => j.standing === 'CANCELLED');

  return (
    <section aria-label="Vendors" className="space-y-2">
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

function JobRow({ job, weddingId, onChanged }: { job: VendorJobView; weddingId: string; onChanged: (s: VendorJobsScreen) => void }) {
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/vendor-os/weddings/${weddingId}/vendors/${job.id}/cancel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      const body = await res.json().catch(() => ({}));
      if (body.success) onChanged(body.data);
      else setProblem(body.error ?? 'That did not go through — please try again');
    } catch {
      setProblem('No connection — please try again');
    } finally {
      setBusy(false);
    }
  }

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
        {job.paid > 0 ? ` · paid ${inr(job.paid)}` : ''}
        {job.owed > 0 && job.paid > 0 ? ` · ${inr(job.owed)} left` : ''}
        {job.charge !== null ? <span className="text-[var(--color-text-muted)]"> · you charge {inr(job.charge)}</span> : null}
      </p>
      {job.workOrder && <p className="text-xs text-[var(--color-text-muted)]">Work order {job.workOrder.number}</p>}
      {job.declineReason && <p className="text-sm text-[var(--color-text-secondary)]">“{job.declineReason}” — cancel this and book someone else.</p>}
      {job.canCancel &&
        (!cancelling ? (
          <button type="button" onClick={() => setCancelling(true)} className="min-h-11 text-sm text-[var(--color-text-secondary)] underline underline-offset-2">
            Cancel this vendor
          </button>
        ) : (
          <div className="space-y-2 rounded-lg bg-[var(--color-bg-surface-muted)] p-3">
            <Textarea label="Why? (kept on record; the vendor sees the job is cancelled)" rows={2} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            {problem && <p role="alert" className="text-sm text-[var(--color-danger-text)]">{problem}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" className="min-h-11" disabled={busy} onClick={() => void cancel()}>
                {busy ? 'Cancelling…' : 'Cancel the vendor'}
              </Button>
              <Button variant="outline" className="min-h-11" onClick={() => setCancelling(false)}>
                Keep them
              </Button>
            </div>
          </div>
        ))}
    </li>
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
