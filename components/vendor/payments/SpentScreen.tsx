'use client';

import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Card, CardEmptyState, CardSkeleton } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import type { MonthCashScreen } from '@/services/venueCostSheet.service';
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, istToday, shiftMonth } from '@/lib/venue/expense';
import ExpenseForm from './ExpenseForm';
import ExpenseList, { inr } from './ExpenseList';
import type { SpentScreen as SpentData } from '@/services/venueExpense.service';

// "Money → Spent" (Venue OS money-out, 13 Dec 2026): what the business paid out in a month, by category, with every entry.
// Loaded venue-scoped from /api/vendor-os/expenses. Recording, changing and reversing need edit_financials; a member who may only
// see money sees the same screen without those buttons.

export default function SpentScreen() {
  const [month, setMonth] = useState(() => istToday(new Date()).slice(0, 7));
  const [category, setCategory] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [weddingId, setWeddingId] = useState('');
  const [data, setData] = useState<SpentData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const q = new URLSearchParams({ month });
  if (category) q.set('category', category);
  if (supplierId) q.set('supplierId', supplierId);
  if (weddingId) q.set('weddingId', weddingId);
  const key = q.toString();
  const loading = loadedKey !== key; // the filters changed and their answer has not come back yet

  // Asks again (after a change) without touching the filters.
  const [tick, setTick] = useState(0);
  const [cash, setCash] = useState<MonthCashScreen | null>(null);
  const load = () => setTick((t) => t + 1);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/expenses?${key}`)
      .then(async (r) => r.json().catch(() => ({})))
      .then((json) => {
        if (!live) return;
        if (json.success) {
          setData(json.data);
          setError(null);
        } else setError(json.error ?? 'Your expenses could not be loaded. Please try again.');
      })
      .catch(() => live && setError('Could not connect — please check your connection.'))
      .finally(() => live && setLoadedKey(key));
    return () => {
      live = false;
    };
  }, [key, tick]);

  // The month in cash — received from customers against everything paid out (step 3). Nothing shown if it cannot be loaded.
  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/money-month?month=${month}`)
      .then((r) => r.json().catch(() => ({})))
      .then((json) => live && setCash(json.success ? json.data : null))
      .catch(() => live && setCash(null));
    return () => {
      live = false;
    };
  }, [month, tick]);

  const thisMonth = istToday(new Date()).slice(0, 7);
  const reversedCount = data ? data.items.filter((i) => i.reversed).length : 0;
  const filtered = !!(category || supplierId || weddingId);

  if (error && !data) {
    return (
      <Card>
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {error}
        </p>
        <Button variant="outline" className="mt-2 min-h-11" onClick={() => load()}>
          Try again
        </Button>
      </Card>
    );
  }
  if (!data) return <CardSkeleton lines={5} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Month before" onClick={() => setMonth(shiftMonth(month, -1))} className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[var(--color-bg-surface-muted)]">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <h2 className="min-w-36 text-center text-lg font-semibold text-[var(--color-text-primary)]">{data.monthLabel}</h2>
          <button
            type="button"
            aria-label="Month after"
            disabled={month >= thisMonth}
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[var(--color-bg-surface-muted)] disabled:opacity-30"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        {data.canEdit && !adding && (
          <Button onClick={() => setAdding(true)} className="inline-flex min-h-11 items-center gap-1">
            <Plus className="h-4 w-4" /> Add expense
          </Button>
        )}
      </div>

      {adding && (
        <Card>
          <h3 className="mb-3 font-semibold text-[var(--color-text-primary)]">New expense</h3>
          <ExpenseForm
            suppliers={data.suppliers}
            bookings={data.bookings}
            onSaved={(saved) => {
              setAdding(false);
              if (saved.date.slice(0, 7) !== month) setMonth(saved.date.slice(0, 7));
              else load();
            }}
            onCancel={() => setAdding(false)}
          />
        </Card>
      )}

      {!filtered && cash && cash.month === month && (
        <Card className="space-y-1">
          <p className="text-xs text-[var(--color-text-muted)]">{cash.monthLabel} in cash</p>
          <dl className="grid grid-cols-3 gap-2">
            <div>
              <dt className="text-xs text-[var(--color-text-muted)]">Came in</dt>
              <dd className="font-semibold tabular-nums sm:text-lg">{inr(cash.moneyIn)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-muted)]">Went out</dt>
              <dd className="font-semibold tabular-nums sm:text-lg">{inr(cash.moneyOut)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-muted)]">Left</dt>
              <dd className={`font-semibold tabular-nums sm:text-lg ${cash.result < 0 ? 'text-[var(--color-danger-text)]' : ''}`}>{cash.result < 0 ? `−${inr(-cash.result)}` : inr(cash.result)}</dd>
            </div>
          </dl>
          <p className="text-xs text-[var(--color-text-muted)]">Payments received from your customers, against expenses and supplier-bill payments dated this month.</p>
        </Card>
      )}

      <Card className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-[var(--color-text-muted)]">{filtered ? 'Spent (filtered)' : 'Spent this month'}</p>
            <p className="text-2xl font-semibold tabular-nums text-[var(--color-text-primary)]">{inr(data.totals.total)}</p>
          </div>
          <p className="text-sm text-[var(--color-text-secondary)]">
            {data.totals.count} {data.totals.count === 1 ? 'entry' : 'entries'}
            {reversedCount > 0 && ` · ${reversedCount} reversed, not counted`}
          </p>
        </div>
        {!filtered && data.billPayments.count > 0 && (
          <p className="text-sm text-[var(--color-text-secondary)]">
            Also paid on supplier bills: <span className="font-semibold tabular-nums text-[var(--color-text-primary)]">{inr(data.billPayments.total)}</span> (
            <a href="/vendor/payments?tab=topay" className="underline underline-offset-2">
              To pay
            </a>
            ) · Paid out in all: <span className="font-semibold tabular-nums text-[var(--color-text-primary)]">{inr(data.paidOut)}</span>
          </p>
        )}
        {data.totals.byCategory.length > 0 && (
          <ul className="space-y-1.5">
            {data.totals.byCategory.map((c) => (
              <li key={c.category} className="text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--color-text-secondary)]">{c.label}</span>
                  <span className="tabular-nums text-[var(--color-text-primary)]">{inr(c.amount)}</span>
                </div>
                <div className="mt-0.5 h-1.5 rounded-full bg-[var(--color-bg-surface-muted)]" aria-hidden>
                  <div className="h-1.5 rounded-full bg-[var(--primary)]" style={{ width: `${Math.max(2, Math.round((c.amount / data.totals.total) * 100))}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-2 sm:grid-cols-3">
        <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} options={[{ value: '', label: 'All categories' }, ...EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABELS[c] }))]} />
        <Select aria-label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} options={[{ value: '', label: 'All suppliers' }, ...data.suppliers.map((s) => ({ value: s.id, label: s.name }))]} />
        <Select aria-label="Booking" value={weddingId} onChange={(e) => setWeddingId(e.target.value)} options={[{ value: '', label: 'All bookings and running costs' }, ...data.bookings.map((b) => ({ value: b.id, label: b.label }))]} />
      </div>

      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {error}
        </p>
      )}

      <div className={loading ? 'opacity-60' : ''}>
        {data.items.length === 0 ? (
          <CardEmptyState
            title={filtered ? 'Nothing matches these filters' : `Nothing recorded for ${data.monthLabel}`}
            description={filtered ? 'Try another category, supplier or booking.' : 'Record what the business pays out — food, decoration, staff, electricity — to see where the money goes and what each booking really earns.'}
            ctaLabel={data.canEdit && !filtered && !adding ? 'Add expense' : undefined}
            onCta={() => setAdding(true)}
          />
        ) : (
          <ExpenseList items={data.items} canEdit={data.canEdit} suppliers={data.suppliers} bookings={data.bookings} onChanged={() => load()} />
        )}
      </div>
    </div>
  );
}
