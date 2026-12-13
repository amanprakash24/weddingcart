'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Plus } from 'lucide-react';
import { Card, CardEmptyState, CardSkeleton } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import StatusPill from '@/components/ui/StatusPill';
import SupplierForm from './SupplierForm';
import ExpenseForm from './ExpenseForm';
import ExpenseList, { inr } from './ExpenseList';
import BillForm from './BillForm';
import BillCard from './BillCard';
import type { BookingOption, ExpenseView, SupplierView } from '@/services/venueExpense.service';
import type { BillView } from '@/services/venueBill.service';

// One supplier of the business's own (Venue OS money-out, 13 Dec 2026): details, everything paid to them, and the actions —
// change, record a payment, archive / bring back, or remove one with nothing on record.

type Data = { supplier: SupplierView; expenses: ExpenseView[]; bills: BillView[]; canEdit: boolean };

export default function SupplierDetail({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [bookings, setBookings] = useState<BookingOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'view' | 'edit' | 'pay' | 'bill' | 'remove'>('view');
  const [busy, setBusy] = useState(false);

  const [tick, setTick] = useState(0);
  const load = () => setTick((t) => t + 1);

  useEffect(() => {
    let live = true;
    Promise.all([
      fetch(`/api/vendor-os/suppliers/${id}`).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) })),
      fetch('/api/vendor-os/expenses').then(async (r) => r.json().catch(() => ({}))),
    ])
      .then(([one, spent]) => {
        if (!live) return;
        if (one.json.success) {
          setData(one.json.data);
          setError(null);
        } else setError(one.status === 404 ? 'This supplier was not found.' : (one.json.error ?? 'This supplier could not be loaded. Please try again.'));
        if (spent.success) setBookings(spent.data.bookings);
      })
      .catch(() => live && setError('Could not connect — please check your connection.'));
    return () => {
      live = false;
    };
  }, [id, tick]);

  async function act(init: RequestInit, after: () => void) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/vendor-os/suppliers/${id}`, { headers: { 'Content-Type': 'application/json' }, ...init });
      const json = await res.json().catch(() => ({}));
      if (json.success) after();
      else setError(json.error ?? 'That did not work. Please try again.');
    } catch {
      setError('Could not connect — please check your connection.');
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link href="/vendor/payments?tab=suppliers" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-2">
      <ArrowLeft className="h-4 w-4" /> All suppliers
    </Link>
  );

  if (!data) {
    return (
      <div className="space-y-3">
        {back}
        {error ? (
          <Card>
            <p role="alert" className="text-sm text-[var(--color-danger-text)]">
              {error}
            </p>
          </Card>
        ) : (
          <CardSkeleton lines={5} />
        )}
      </div>
    );
  }

  const s = data.supplier;
  const suppliersForForm = [{ id: s.id, name: s.name }];

  return (
    <div className="space-y-4">
      {back}

      <Card className="space-y-2">
        {mode === 'edit' ? (
          <SupplierForm existing={s} onSaved={() => (setMode('view'), load())} onCancel={() => setMode('view')} />
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-xl font-semibold text-[var(--color-text-primary)]">{s.name}</h2>
                {s.supplies && <p className="text-sm text-[var(--color-text-secondary)]">{s.supplies}</p>}
                {s.archived && <StatusPill status="neutral">Archived — not offered for new payments</StatusPill>}
              </div>
              <div className="text-right">
                <p className="text-xs text-[var(--color-text-muted)]">Paid so far</p>
                <p className="text-xl font-semibold tabular-nums">{inr(s.spent)}</p>
                {s.owed > 0 && <p className="text-sm font-semibold text-[var(--color-danger-text)]">{inr(s.owed)} still owed</p>}
              </div>
            </div>
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {s.phone && (
                <div>
                  <dt className="text-xs text-[var(--color-text-muted)]">Mobile</dt>
                  <dd>
                    <a href={`tel:+91${s.phone}`} className="underline underline-offset-2">
                      {s.phone}
                    </a>
                  </dd>
                </div>
              )}
              {s.gstin && (
                <div>
                  <dt className="text-xs text-[var(--color-text-muted)]">GST number</dt>
                  <dd>{s.gstin}</dd>
                </div>
              )}
              {s.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-[var(--color-text-muted)]">Notes</dt>
                  <dd>{s.notes}</dd>
                </div>
              )}
            </dl>
            {data.canEdit && (
              <div className="flex flex-wrap gap-2 pt-1">
                {!s.archived && (
                  <>
                    <Button onClick={() => setMode('bill')} className="inline-flex min-h-11 items-center gap-1">
                      <Plus className="h-4 w-4" /> Record a bill
                    </Button>
                    <Button variant="outline" onClick={() => setMode('pay')} className="inline-flex min-h-11 items-center gap-1">
                      <Plus className="h-4 w-4" /> Paid without a bill
                    </Button>
                  </>
                )}
                <Button variant="outline" onClick={() => setMode('edit')} className="min-h-11">
                  Change details
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => act({ method: 'PATCH', body: JSON.stringify({ archived: !s.archived }) }, () => load())} className="min-h-11">
                  {s.archived ? 'Bring back' : 'Archive'}
                </Button>
                {data.expenses.length === 0 && s.billCount === 0 && (
                  <Button variant="outline" onClick={() => setMode('remove')} className="min-h-11 text-[var(--color-danger-text)]">
                    Remove
                  </Button>
                )}
              </div>
            )}
            {mode === 'remove' && (
              <div className="space-y-2 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface-muted)] p-3">
                <p className="text-sm">Remove {s.name}? Nothing has been paid to them, so nothing is lost.</p>
                <div className="flex gap-2">
                  <Button variant="danger" disabled={busy} onClick={() => act({ method: 'DELETE' }, () => router.push('/vendor/payments?tab=suppliers'))} className="min-h-11">
                    Remove
                  </Button>
                  <Button variant="outline" onClick={() => setMode('view')} className="min-h-11">
                    Keep
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-[var(--color-danger-text)]">
            {error}
          </p>
        )}
      </Card>

      {mode === 'pay' && (
        <Card>
          <h3 className="mb-3 font-semibold">Payment to {s.name}</h3>
          <ExpenseForm suppliers={suppliersForForm} bookings={bookings} fixedSupplierId={s.id} onSaved={() => (setMode('view'), load())} onCancel={() => setMode('view')} />
        </Card>
      )}

      {mode === 'bill' && (
        <Card>
          <h3 className="mb-3 font-semibold">Bill from {s.name}</h3>
          <BillForm suppliers={suppliersForForm} bookings={bookings} fixedSupplierId={s.id} onSaved={() => (setMode('view'), load())} onCancel={() => setMode('view')} />
        </Card>
      )}

      <h3 className="text-base font-semibold text-[var(--color-text-primary)]">Bills</h3>
      {data.bills.length === 0 ? (
        <CardEmptyState title="No bills from them yet" description="Bills you record for this supplier, and what is still owed on each, show here." />
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {data.bills.map((b) => (
            <li key={b.id}>
              <BillCard bill={b} canEdit={data.canEdit} suppliers={suppliersForForm} bookings={bookings} onChanged={load} showSupplier={false} />
            </li>
          ))}
        </ul>
      )}

      <h3 className="text-base font-semibold text-[var(--color-text-primary)]">Paid without a bill</h3>
      {data.expenses.length === 0 ? (
        <CardEmptyState title="Nothing paid without a bill" description="Payments made straight away, with no bill, show here." />
      ) : (
        <ExpenseList items={data.expenses} canEdit={data.canEdit} suppliers={s.archived ? [] : suppliersForForm} bookings={bookings} onChanged={() => load()} showSupplier={false} />
      )}
    </div>
  );
}
