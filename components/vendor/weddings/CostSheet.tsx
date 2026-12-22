'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardSkeleton } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { inr } from '@/components/vendor/payments/ExpenseList';
import type { CostSheetScreen } from '@/services/venueCostSheet.service';

// A booking's cost sheet (Venue OS money-out, step 3): what it was agreed at against what it is expected to cost and has cost so
// far, by category, and what it earns. Shown only to a member who may see money — anyone else gets nothing back (403) and sees
// nothing here. Costs come from the expenses and supplier bills recorded for this booking (Money → Spent / To pay).

const signed = (n: number) => (n < 0 ? `−${inr(-n)}` : inr(n));

function EstimateForm({ sheet, onSaved, onCancel }: { sheet: CostSheetScreen; onSaved: (s: CostSheetScreen) => void; onCancel: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(Object.fromEntries(sheet.categories.map((c) => [c.category, c.estimate === null ? '' : String(c.estimate)])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/vendor-os/weddings/${sheet.booking.id}/cost-sheet`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lines: sheet.categories.map((c) => ({ category: c.category, amount: values[c.category] })) }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.success) {
        onSaved(json.data);
        return;
      }
      setErrors(json.fieldErrors ?? {});
      setProblem(json.error ?? 'It could not be saved. Please try again.');
    } catch {
      setProblem('Could not connect — please check your connection.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3" noValidate>
      <p className="text-sm text-[var(--color-text-secondary)]">What you expect this event to cost, in rupees. Leave a line blank if it does not apply.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {sheet.categories.map((c) => (
          <Input
            key={c.category}
            label={c.label}
            inputMode="numeric"
            placeholder="—"
            value={values[c.category]}
            onChange={(e) => setValues({ ...values, [c.category]: e.target.value })}
            error={errors[c.category]}
          />
        ))}
      </div>
      {problem && (
        <p role="alert" className="text-sm text-[var(--color-danger-text)]">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving} className="min-h-11">
          {saving ? 'Saving…' : 'Save estimates'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} className="min-h-11">
          Cancel
        </Button>
      </div>
    </form>
  );
}

export default function CostSheet({ weddingId }: { weddingId: string }) {
  const [sheet, setSheet] = useState<CostSheetScreen | null | undefined>(undefined); // null = not shown to this member
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/vendor-os/weddings/${weddingId}/cost-sheet`)
      .then((r) => r.json().catch(() => ({})))
      .then((json) => live && setSheet(json.success ? json.data : null))
      .catch(() => live && setSheet(null));
    return () => {
      live = false;
    };
  }, [weddingId]);

  if (sheet === null) return null;
  const heading = 'text-sm font-semibold uppercase tracking-wide text-[var(--color-text-muted)]'; // as the booking page's other sections
  if (sheet === undefined) {
    return (
      <section aria-label="Cost sheet" className="space-y-2">
        <h2 className={heading}>Cost sheet</h2>
        <CardSkeleton lines={4} />
      </section>
    );
  }

  const s = sheet;
  const nothing = s.rows.length === 0 && !s.vendors;
  return (
    <section aria-label="Cost sheet" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={heading}>Cost sheet</h2>
        {s.canEdit && !editing && (
          <Button variant="outline" onClick={() => setEditing(true)} className="min-h-11">
            {s.totals.estimate > 0 ? 'Change estimates' : 'Add estimates'}
          </Button>
        )}
      </div>

      {editing ? (
        <Card>
          <EstimateForm
            sheet={s}
            onSaved={(next) => {
              setSheet(next);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        </Card>
      ) : (
        <Card className="space-y-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-[var(--color-text-muted)]">Agreed</dt>
              <dd className="text-base font-semibold tabular-nums">{s.income ? inr(s.income.agreed) : '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-muted)]">Expected costs</dt>
              <dd className="text-base font-semibold tabular-nums">{inr(s.totals.expected)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-muted)]">Expected to earn</dt>
              <dd className={`text-base font-semibold tabular-nums ${s.result.expected !== null && s.result.expected < 0 ? 'text-[var(--color-danger-text)]' : ''}`}>
                {s.result.expected !== null ? signed(s.result.expected) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--color-text-muted)]">Cash so far</dt>
              <dd className={`text-base font-semibold tabular-nums ${s.result.cash < 0 ? 'text-[var(--color-danger-text)]' : ''}`}>{signed(s.result.cash)}</dd>
            </div>
          </dl>
          <p className="text-xs text-[var(--color-text-muted)]">
            {s.income ? `Received ${inr(s.income.received)} of ${inr(s.income.agreed)}; paid out ${inr(s.totals.paidOut)}` : `No agreement on record yet; paid out ${inr(s.totals.paidOut)}`}
            {s.totals.stillOwed > 0 ? `; ${inr(s.totals.stillOwed)} still owed` : ''}. Expected costs take the larger of your estimate and what is spent, per line.
          </p>

          {nothing ? (
            <p className="rounded-lg bg-[var(--color-bg-surface-muted)] p-3 text-sm text-[var(--color-text-secondary)]">
              No estimates or costs yet. {s.canEdit ? 'Add what you expect this event to cost; ' : ''}costs show here when you record an expense or a supplier bill for this booking in{' '}
              <Link href="/vendor/payments?tab=spent" className="underline underline-offset-2">
                Money
              </Link>
              .
            </p>
          ) : (
            <div>
              <table className="w-full table-fixed text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs text-[var(--color-text-muted)]">
                    <th scope="col" className="w-[42%] py-2 pr-2 font-medium">
                      For
                    </th>
                    <th scope="col" className="py-2 pr-2 text-right font-medium">
                      Estimate
                    </th>
                    <th scope="col" className="py-2 text-right font-medium">
                      Spent
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.rows.map((r) => (
                    <tr key={r.category} className="border-b border-[var(--color-border-subtle)] align-top">
                      <th scope="row" className="py-2 pr-2 text-left font-normal">
                        {r.label}
                        {r.stillOwed > 0 && <span className="block text-xs text-[var(--color-text-muted)]">{inr(r.stillOwed)} still owed</span>}
                      </th>
                      <td className="py-2 pr-2 text-right tabular-nums">{r.estimate !== null ? inr(r.estimate) : '—'}</td>
                      <td className="py-2 text-right tabular-nums">
                        {inr(r.actual)}
                        {r.over > 0 && <span className="block text-xs font-semibold text-[var(--color-danger-text)]">{inr(r.over)} over</span>}
                      </td>
                    </tr>
                  ))}
                  {s.vendors && (
                    <tr className="border-b border-[var(--color-border-subtle)] align-top">
                      <th scope="row" className="py-2 pr-2 text-left font-normal">
                        Vendors booked ({s.vendors.count})
                        {s.vendors.owed > 0 && <span className="block text-xs text-[var(--color-text-muted)]">{inr(s.vendors.owed)} still owed</span>}
                      </th>
                      <td className="py-2 pr-2 text-right tabular-nums">—</td>
                      <td className="py-2 text-right tabular-nums">{inr(s.vendors.cost)}</td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <th scope="row" className="py-2 pr-2 text-left">
                      Total
                    </th>
                    <td className="py-2 pr-2 text-right tabular-nums">{inr(s.totals.estimate)}</td>
                    <td className="py-2 text-right tabular-nums">{inr(s.totals.actual)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {s.editNote && <p className="text-xs text-[var(--color-text-muted)]">{s.editNote}</p>}
          <p className="text-xs text-[var(--color-text-muted)]">
            {s.costCount.expenses} {s.costCount.expenses === 1 ? 'expense' : 'expenses'} and {s.costCount.bills} {s.costCount.bills === 1 ? 'bill' : 'bills'} recorded for this booking ·{' '}
            <Link href={`/vendor/payments?tab=topay`} className="underline underline-offset-2">
              bills
            </Link>{' '}
            ·{' '}
            <Link href={`/vendor/payments?tab=spent`} className="underline underline-offset-2">
              expenses
            </Link>
          </p>
        </Card>
      )}
    </section>
  );
}
