'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { Card, CardEmptyState, CardSkeleton } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import BillForm from './BillForm';
import BillCard from './BillCard';
import { inr } from './ExpenseList';
import type { ToPayScreen as ToPayData } from '@/services/venueBill.service';
import type { OwedVendorJobs } from '@/services/venueVendorJob.service';

// "Money → To pay" (Venue OS money-out, step 2): what the business owes its suppliers — overdue first — and every bill's payments.
// Loaded venue-scoped from /api/vendor-os/bills. Recording, paying, changing and cancelling need edit_financials.

export default function ToPayScreen() {
  const [showAll, setShowAll] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [weddingId, setWeddingId] = useState('');
  const [data, setData] = useState<ToPayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const load = () => setTick((t) => t + 1);

  const q = new URLSearchParams();
  if (showAll) q.set('show', 'all');
  if (supplierId) q.set('supplierId', supplierId);
  if (weddingId) q.set('weddingId', weddingId);
  const key = q.toString();
  const loading = loadedKey !== key;

  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/bills?${key}`)
      .then(async (r) => r.json().catch(() => ({})))
      .then((json) => {
        if (!live) return;
        if (json.success) {
          setData(json.data);
          setError(null);
        } else setError(json.error ?? 'Your bills could not be loaded. Please try again.');
      })
      .catch(() => live && setError('Could not connect — please check your connection.'))
      .finally(() => live && setLoadedKey(key));
    return () => {
      live = false;
    };
  }, [key, tick]);

  if (error && !data) {
    return (
      <Card>
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {error}
        </p>
        <Button variant="outline" className="mt-2 min-h-11" onClick={load}>
          Try again
        </Button>
      </Card>
    );
  }
  if (!data) return <CardSkeleton lines={5} />;

  const s = data.summary;
  const filtered = !!(supplierId || weddingId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">To pay</h2>
        {data.canEdit && !adding && (
          <Button onClick={() => setAdding(true)} className="inline-flex min-h-11 items-center gap-1">
            <Plus className="h-4 w-4" /> Add bill
          </Button>
        )}
      </div>

      {adding && (
        <Card>
          <h3 className="mb-3 font-semibold text-[var(--color-text-primary)]">New bill</h3>
          <BillForm suppliers={data.suppliers} bookings={data.bookings} onSaved={() => (setAdding(false), load())} onCancel={() => setAdding(false)} />
        </Card>
      )}

      <div className="grid grid-cols-3 gap-2">
        <Card className="space-y-0.5">
          <p className="text-xs text-[var(--color-text-muted)]">Owed in all</p>
          <p className="text-lg font-semibold tabular-nums sm:text-2xl">{inr(s.owed)}</p>
          {(s.vendorCount ?? 0) > 0 && <p className="text-xs text-[var(--color-text-muted)]">incl. vendors {inr(s.vendorOwed ?? 0)}</p>}
        </Card>
        <Card variant={s.overdueCount > 0 ? 'attention' : 'default'} className="space-y-0.5">
          <p className="text-xs text-[var(--color-text-muted)]">Overdue</p>
          <p className={`text-lg font-semibold tabular-nums sm:text-2xl ${s.overdueCount > 0 ? 'text-[var(--color-danger-text)]' : ''}`}>{inr(s.overdue)}</p>
          <p className="text-xs text-[var(--color-text-muted)]">
            {s.overdueCount} {s.overdueCount === 1 ? 'bill' : 'bills'}
          </p>
        </Card>
        <Card className="space-y-0.5">
          <p className="text-xs text-[var(--color-text-muted)]">Due in 7 days</p>
          <p className="text-lg font-semibold tabular-nums sm:text-2xl">{inr(s.dueSoon)}</p>
          <p className="text-xs text-[var(--color-text-muted)]">
            {s.dueSoonCount} {s.dueSoonCount === 1 ? 'bill' : 'bills'}
          </p>
        </Card>
      </div>

      <VendorsToPay jobs={data.vendorJobs} />

      {data.vendorJobs.items.length > 0 && <h3 className="pt-1 text-base font-semibold text-[var(--color-text-primary)]">Supplier bills</h3>}

      <div className="grid gap-2 sm:grid-cols-3">
        <Select aria-label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} options={[{ value: '', label: 'All suppliers' }, ...data.suppliers.map((x) => ({ value: x.id, label: x.name }))]} />
        <Select aria-label="Event" value={weddingId} onChange={(e) => setWeddingId(e.target.value)} options={[{ value: '', label: 'All events and running costs' }, ...data.bookings.map((b) => ({ value: b.id, label: b.label }))]} />
        <Select
          aria-label="Which bills"
          value={showAll ? 'all' : 'owed'}
          onChange={(e) => setShowAll(e.target.value === 'all')}
          options={[
            { value: 'owed', label: 'Still to pay' },
            { value: 'all', label: 'All bills (paid and cancelled too)' },
          ]}
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {error}
        </p>
      )}

      <div className={loading ? 'opacity-60' : ''}>
        {data.items.length === 0 ? (
          <CardEmptyState
            title={filtered || showAll ? 'No bills here' : data.vendorJobs.items.length > 0 ? 'No supplier bills to pay' : 'Nothing to pay right now'}
            description={
              filtered || showAll
                ? 'Try another supplier or event.'
                : 'Record a supplier’s bill when it comes in — with a pay-by date, it shows here before it is late, and on Today.'
            }
            ctaLabel={data.canEdit && !adding && !filtered ? 'Add bill' : undefined}
            onCta={() => setAdding(true)}
          />
        ) : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {data.items.map((b) => (
              <li key={b.id}>
                <BillCard bill={b} canEdit={data.canEdit} suppliers={data.suppliers} bookings={data.bookings} onChanged={load} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const dayWords = (ymd: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));

// Vivah OS vendors the business still owes (22 Dec 2026). They are paid from the event's Vendors card, where the final payment
// waits for Work checked — so each row opens the event.
function VendorsToPay({ jobs }: { jobs: OwedVendorJobs }) {
  if (jobs.items.length === 0) return null;
  return (
    <section aria-labelledby="vendors-to-pay" className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="vendors-to-pay" className="text-base font-semibold text-[var(--color-text-primary)]">
          Vendors to pay
        </h3>
        <span className="text-sm font-semibold tabular-nums">{inr(jobs.items.reduce((t, j) => t + j.owed, 0))}</span>
      </div>
      <ul className="grid gap-2 lg:grid-cols-2">
        {jobs.items.map((j) => (
          <li key={j.jobId}>
            <Link href={`/vendor/weddings/${j.event.id}#vendors`} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--primary)]">
              <Card className="space-y-1 transition-colors hover:bg-[var(--color-bg-surface-muted)]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--color-text-primary)]">{j.vendor}</p>
                    <p className="text-sm text-[var(--color-text-secondary)]">
                      {j.service}
                      {j.function ? ` · ${j.function}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold tabular-nums">{inr(j.owed)}</p>
                    <p className="text-xs text-[var(--color-text-muted)]">still to pay</p>
                  </div>
                </div>
                <p className="text-xs text-[var(--color-text-muted)]">
                  {j.event.name} · {dayWords(j.event.date)} · paid {inr(j.paid)} of {inr(j.pay)}
                  {j.invoice ? ` · ${j.invoice.number}` : ''}
                </p>
                <p className={`text-xs ${j.verified ? 'text-[var(--color-success-text)]' : 'text-[var(--color-text-muted)]'}`}>
                  {j.verified ? 'Work checked — the final payment can go' : 'Final payment waits for Work checked'} · Pay on the event ›
                </p>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
