'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { Card, CardEmptyState, CardSkeleton } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import StatusPill from '@/components/ui/StatusPill';
import SupplierForm from './SupplierForm';
import { inr } from './ExpenseList';
import type { SupplierView } from '@/services/venueExpense.service';

// "Money → Suppliers" (Venue OS money-out, 13 Dec 2026): the people and shops the business pays, with what has been spent with
// each. Archived ones are listed last; their history stays.

export default function SuppliersScreen() {
  const [data, setData] = useState<{ items: SupplierView[]; canEdit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [tick, setTick] = useState(0);
  const load = () => setTick((t) => t + 1);

  useEffect(() => {
    let live = true;
    fetch('/api/vendor-os/suppliers')
      .then(async (r) => r.json().catch(() => ({})))
      .then((json) => {
        if (!live) return;
        if (json.success) {
          setData(json.data);
          setError(null);
        } else setError(json.error ?? 'Your suppliers could not be loaded. Please try again.');
      })
      .catch(() => live && setError('Could not connect — please check your connection.'));
    return () => {
      live = false;
    };
  }, [tick]);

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
  if (!data) return <CardSkeleton lines={4} />;

  const active = data.items.filter((s) => !s.archived);
  const archived = data.items.filter((s) => s.archived);

  const row = (s: SupplierView) => (
    <li key={s.id}>
      <Link href={`/vendor/payments/suppliers/${s.id}`} className="block">
        <Card variant="clickable" className={`flex items-center justify-between gap-3 ${s.archived ? 'opacity-70' : ''}`}>
          <div className="min-w-0">
            <p className="font-semibold text-[var(--color-text-primary)]">{s.name}</p>
            <p className="truncate text-sm text-[var(--color-text-secondary)]">{[s.supplies, s.phone].filter(Boolean).join(' · ') || 'No details yet'}</p>
            {s.archived && <StatusPill status="neutral">Archived</StatusPill>}
          </div>
          <div className="shrink-0 text-right">
            <p className="font-semibold tabular-nums text-[var(--color-text-primary)]">{inr(s.spent)} paid</p>
            {s.owed > 0 ? (
              <p className="text-xs font-semibold text-[var(--color-danger-text)]">{inr(s.owed)} still owed</p>
            ) : (
              <p className="text-xs text-[var(--color-text-muted)]">Nothing owed</p>
            )}
          </div>
        </Card>
      </Link>
    </li>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">Suppliers</h2>
        {data.canEdit && !adding && (
          <Button onClick={() => setAdding(true)} className="inline-flex min-h-11 items-center gap-1">
            <Plus className="h-4 w-4" /> Add supplier
          </Button>
        )}
      </div>

      {adding && (
        <Card>
          <h3 className="mb-3 font-semibold text-[var(--color-text-primary)]">New supplier</h3>
          <SupplierForm onSaved={() => (setAdding(false), load())} onCancel={() => setAdding(false)} />
        </Card>
      )}

      {data.items.length === 0 ? (
        <CardEmptyState
          title="No suppliers yet"
          description="Add the caterers, decorators, tent and light people and shops you pay, to see what you spend with each."
          ctaLabel={data.canEdit && !adding ? 'Add supplier' : undefined}
          onCta={() => setAdding(true)}
        />
      ) : (
        <>
          <ul className="space-y-2">{active.map(row)}</ul>
          {archived.length > 0 && (
            <>
              <h3 className="pt-2 text-sm font-semibold text-[var(--color-text-secondary)]">Archived</h3>
              <ul className="space-y-2">{archived.map(row)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
