'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { WorkspaceWeddingEvent, VendorBookingStatus } from '@/components/wedding/workspace/types';
import { PAYOUT_STATUS_LABELS, PAYOUT_STATUS_COLORS } from '@/components/wedding/workspace/constants';
import { dateWords, functionLabel, type VendorRow } from '@/lib/wedding/controlRoom';
import { functionSpend } from '@/lib/wedding/functions';
import { UnassignedRow, useAction, type AssignInput } from '@/components/wedding/plan/VendorsToSortOut';
import VendorPicker, { type VendorHit } from '@/components/wedding/plan/VendorPicker';
import FunctionForm, { draftFromEvent, emptyDraft, type FunctionPayload } from './FunctionForm';
import { useWorkspaceMoney } from '@/components/wedding/workspace/MoneyContext';
import CoupleFunctionReview from './CoupleFunctionReview';

type Booking = WorkspaceWeddingEvent['vendorBookings'][number];
type FunctionChoice = { id: string; name: string; date: string };

export interface ServiceDetailsInput {
  weddingEventId: string | null; // null = not part of any function
  serviceDate: string | null; // YYYY-MM-DD
  serviceCategory: string | null;
  description: string | null;
  reissueWorkOrder?: boolean; // cancel the issued work order and issue a new one with these details
}

// The India day (YYYY-MM-DD) of a stored date, for a date input.
const dayOf = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso)) : '');

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const btn = 'min-h-9 rounded-lg px-3 py-1.5 text-sm font-medium';
const ghost = `${btn} border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40`;
const input = 'min-h-9 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm';

const STATUS_LABEL: Record<VendorBookingStatus, string> = {
  PENDING_VENDOR_CONFIRMATION: 'Waiting for their yes',
  CONFIRMED: 'Confirmed',
  DECLINED: 'Declined',
  CUSTOMER_APPROVAL_PENDING: 'Awaiting customer approval',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
};
const STATUS_TONE: Record<VendorBookingStatus, string> = {
  PENDING_VENDOR_CONFIRMATION: 'bg-amber-100 text-amber-800',
  CONFIRMED: 'bg-emerald-100 text-emerald-700',
  DECLINED: 'bg-red-100 text-red-700',
  CUSTOMER_APPROVAL_PENDING: 'bg-violet-100 text-violet-700',
  CANCELLED: 'bg-gray-200 text-gray-600',
  COMPLETED: 'bg-blue-100 text-blue-700',
};

export interface FunctionsHandlers {
  onAddFunction: (payload: FunctionPayload) => Promise<void>;
  onUpdateFunction: (functionId: string, payload: FunctionPayload) => Promise<void>;
  onDeleteFunction: (functionId: string) => Promise<void>;
  onConfirm: (vendorBookingId: string) => Promise<void>;
  onDecline: (vendorBookingId: string, reason: string) => Promise<void>;
  onComplete: (vendorBookingId: string, onTime: boolean) => Promise<void>;
  onCancelVendor: (vendorBookingId: string, reason: string) => Promise<void>;
  onReplaceVendor: (vendorBookingId: string, input: { vendorId: string; agreedPrice: number; reason: string }) => Promise<void>;
  onEditPrice: (vendorBookingId: string, agreedPrice: number) => Promise<void>;
  onAddService: (weddingEventId: string, vendorId: string, agreedPrice: number) => Promise<void>;
  onAssign: (input: AssignInput) => Promise<void>;
  onRemoveService: (taskId: string) => Promise<void>;
  onCalculatePayout: (vendorBookingId: string) => Promise<void>;
  onMarkPayoutPaid: (payoutId: string) => Promise<void>;
  // What a service is (PR A, 26 Nov 2026): move it to another function, or change its date, category or description.
  onEditServiceDetails?: (vendorBookingId: string, input: ServiceDetailsInput) => Promise<void>;
  // Couple-controlled functions (22 Nov 2026): where staff confirm a couple's function, and how the panel reloads after.
  functionDecisionBase?: string;
  onRefresh?: () => Promise<unknown> | void;
}

// The wedding's functions, each with its date, place, budget and the services (vendors) it needs — and the actions to run them:
// add / edit / delete a function; confirm, decline, complete, re-price, replace or cancel a vendor; assign one to a quoted service.
export default function FunctionsPanel({ events, unassigned, defaultCity, servicesWithoutFunction = [], ...h }: { events: WorkspaceWeddingEvent[]; unassigned: VendorRow[]; defaultCity: string; servicesWithoutFunction?: Booking[] } & FunctionsHandlers) {
  const [adding, setAdding] = useState(false);
  const functions = events.map((e) => ({ id: e.id, name: functionLabel(e), date: e.date }));
  // Services that are not part of any function — Accommodation, Catering, a hall … (PR A correction, 26 Nov 2026)
  const loose = servicesWithoutFunction.filter((b) => b.status !== 'CANCELLED');
  const looseUnassigned = unassigned.filter((r) => !r.weddingEventId);
  return (
    <div className="space-y-4">
    {(loose.length > 0 || looseUnassigned.length > 0) && (
      <section aria-label="Services not part of a function" className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-5">
        <h2 className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Services · not part of a function · {loose.length + looseUnassigned.length}</h2>
        <p className="mt-1 text-xs text-gray-500">Accommodation, catering, a hall … each on its own date. Use <b>Edit details</b> to put one under a function.</p>
        <div className="mt-3 grid grid-cols-1 gap-2">
          {[...loose]
            .sort((a, b) => (a.serviceDate ?? '').localeCompare(b.serviceDate ?? ''))
            .map((b) => <ServiceRow key={b.id} booking={b} functionId={null} functions={functions} {...h} />)}
          {looseUnassigned.map((row) => <UnassignedService key={row.key} row={row} onAssign={h.onAssign} onRemove={h.onRemoveService} />)}
        </div>
      </section>
    )}
    <FunctionsSection events={events} unassigned={unassigned} defaultCity={defaultCity} functions={functions} adding={adding} setAdding={setAdding} {...h} />
    </div>
  );
}

// A quoted service still waiting for a vendor (the coordinator and the founder assign it; others only see that it waits).
function UnassignedService({ row, onAssign, onRemove }: { row: VendorRow; onAssign: FunctionsHandlers['onAssign']; onRemove: FunctionsHandlers['onRemoveService'] }) {
  const { vendorMoney } = useWorkspaceMoney();
  return (
    <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-3">
      {vendorMoney ? <UnassignedRow row={row} onAssign={onAssign} onRemove={onRemove} /> : <p className="text-sm text-gray-700">{row.name} — not assigned to a vendor yet</p>}
    </div>
  );
}

function FunctionsSection({ events, unassigned, defaultCity, functions, adding, setAdding, ...h }: { events: WorkspaceWeddingEvent[]; unassigned: VendorRow[]; defaultCity: string; functions: FunctionChoice[]; adding: boolean; setAdding: (v: boolean) => void } & FunctionsHandlers) {
  return (
    <section aria-label="Functions" className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Functions & Services · {events.length}</h2>
        {!adding && <button type="button" onClick={() => setAdding(true)} className={`${btn} inline-flex items-center gap-1 bg-gray-900 text-white`}><Plus className="h-4 w-4" aria-hidden />Add function</button>}
      </div>
      {adding && (
        <div className="mt-3">
          <FunctionForm initial={emptyDraft(defaultCity)} submitLabel="Add function" onSubmit={async (p) => { await h.onAddFunction(p); setAdding(false); }} onCancel={() => setAdding(false)} />
        </div>
      )}
      {events.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500">No functions yet. Add the first one — the wedding day, or a Haldi or Mehndi before it.</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-4">
          {events.map((event) => (
            <FunctionCard
              key={event.id}
              event={event}
              unassigned={unassigned.filter((r) => r.weddingEventId === event.id)}
              functions={functions}
              {...h}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function FunctionCard({ event, unassigned, functions, ...h }: { event: WorkspaceWeddingEvent; unassigned: VendorRow[]; functions: FunctionChoice[] } & FunctionsHandlers) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingService, setAddingService] = useState(false);
  const del = useAction();
  const active = event.vendorBookings.filter((b) => b.status !== 'CANCELLED');
  const cancelled = event.vendorBookings.filter((b) => b.status === 'CANCELLED');
  const spend = functionSpend(event.budget, event.vendorBookings);
  const place = [event.venueName, event.city].filter(Boolean).join(', ');
  // Vendor prices are only for the coordinator and the founder (MoneyContext); without them "Booked" would read ₹0.
  const { vendorMoney } = useWorkspaceMoney();

  return (
    <div className="rounded-xl border border-gray-100 p-3 sm:p-4">
      {editing ? (
        <FunctionForm initial={draftFromEvent(event)} submitLabel="Save function" onSubmit={async (p) => { await h.onUpdateFunction(event.id, p); setEditing(false); }} onCancel={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-gray-900">{functionLabel(event)}</h3>
            <p className="mt-0.5 text-xs text-gray-500">{[dateWords(event.date), event.startTime, place].filter(Boolean).join(' · ')}</p>
            {h.functionDecisionBase && <CoupleFunctionReview fn={event} decisionUrl={`${h.functionDecisionBase}/${event.id}/decision`} onDecided={() => h.onRefresh?.()} />}
            {vendorMoney && (event.budget !== null || spend.booked > 0) && (
              <p className="mt-0.5 text-xs text-gray-500">
                {event.budget !== null ? `Budget ${money(event.budget)} · ` : ''}Booked {money(spend.booked)}
                {spend.over > 0 && <span className="font-semibold text-amber-800"> · {money(spend.over)} over budget</span>}
              </p>
            )}
            {!vendorMoney && event.budget !== null && <p className="mt-0.5 text-xs text-gray-500">Budget {money(event.budget)}</p>}
          </div>
          {!deleting && (
            <div className="flex shrink-0 gap-1">
              <button type="button" onClick={() => setEditing(true)} className={ghost}>Edit</button>
              <button type="button" onClick={() => setDeleting(true)} className={`${btn} text-gray-500 hover:bg-gray-100`}>Delete</button>
            </div>
          )}
        </div>
      )}

      {deleting && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm">
          <span className="text-gray-700">Delete {functionLabel(event)}? This cannot be undone.</span>
          <button type="button" disabled={del.busy} onClick={() => del.run(async () => { await h.onDeleteFunction(event.id); })} className={`${btn} bg-red-600 text-white disabled:opacity-40`}>{del.busy ? 'Deleting…' : 'Delete function'}</button>
          <button type="button" disabled={del.busy} onClick={() => setDeleting(false)} className={`${btn} text-gray-500 hover:bg-gray-100`}>Keep it</button>
          {del.error && <span role="alert" className="w-full text-xs text-red-600">{del.error}</span>}
        </div>
      )}

      {!editing && (
        <div className="mt-3 grid grid-cols-1 gap-2">
          {active.map((b) => <ServiceRow key={b.id} booking={b} functionId={event.id} functions={functions} {...h} />)}
          {unassigned.map((row) => (
            <div key={row.key} className="rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-3">
              {vendorMoney ? <UnassignedRow row={row} onAssign={h.onAssign} onRemove={h.onRemoveService} /> : <p className="text-sm text-gray-700">{row.name} — not assigned to a vendor yet</p>}
            </div>
          ))}
          {active.length === 0 && unassigned.length === 0 && <p className="text-sm text-gray-500">No services for this function yet.</p>}
          {cancelled.length > 0 && <p className="text-xs text-gray-400">Cancelled: {cancelled.map((b) => b.vendorName).join(', ')}</p>}
          {!vendorMoney ? null : addingService ? (
            <AddService onAdd={async (vendorId, price) => { await h.onAddService(event.id, vendorId, price); setAddingService(false); }} onCancel={() => setAddingService(false)} />
          ) : (
            <div><button type="button" onClick={() => setAddingService(true)} className={`${btn} inline-flex items-center gap-1 text-emerald-700 hover:bg-emerald-50`}><Plus className="h-4 w-4" aria-hidden />Add service</button></div>
          )}
        </div>
      )}
    </div>
  );
}

type Mode = 'idle' | 'declining' | 'completing' | 'cancelling' | 'replacing' | 'pricing' | 'details';

function ServiceRow({ booking, functionId, functions, ...h }: { booking: Booking; functionId: string | null; functions: FunctionChoice[] } & FunctionsHandlers) {
  const [mode, setMode] = useState<Mode>('idle');
  const [reason, setReason] = useState('');
  const [price, setPrice] = useState(String(booking.agreedPrice));
  const [picked, setPicked] = useState<VendorHit | null>(null);
  const [newPrice, setNewPrice] = useState(String(booking.agreedPrice));
  const { busy, error, run } = useAction();
  const back = () => { setMode('idle'); setReason(''); setPicked(null); };
  const done = (fn: () => Promise<void>) => run(async () => { await fn(); back(); });
  const s = booking.status;
  const ours = booking.provider === 'SHAADI_SHOPPING'; // arranged by Shaadi Shopping itself — no vendor
  const canChange = s === 'PENDING_VENDOR_CONFIRMATION' || s === 'CONFIRMED';
  const amount = (text: string) => Number(text.replace(/,/g, ''));
  const valid = (text: string) => Number.isInteger(amount(text)) && amount(text) > 0;
  // Prices, payouts and every vendor action are for the coordinator and the founder; commission for the founder (MoneyContext).
  const { vendorMoney, commission } = useWorkspaceMoney();

  const markPaid = () => {
    if (!booking.payout) return;
    if (!window.confirm('Confirm the bank/UPI transfer has been made manually?')) return;
    return run(async () => { await h.onMarkPayoutPaid((booking.payout as NonNullable<Booking['payout']>).id); });
  };

  return (
    <div className="rounded-xl border border-gray-100 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900">{booking.vendorName}</p>
          {/* What the service is (PR A): its quotation line's words, category and day; older services show the vendor's category. */}
          {booking.description && <p className="text-sm text-gray-800">{booking.description}</p>}
          <p className="text-xs text-gray-500">
            {[booking.serviceCategory || booking.vendorCategory, booking.serviceDate ? dateWords(booking.serviceDate) : null].filter(Boolean).join(' · ')}
            {vendorMoney && !(booking.quotedPrice !== null && (booking.discountShare ?? 0) > 0) ? ` · ${money(booking.agreedPrice)}` : ''}
          </p>
          {/* Quoted price on top, the discount under it, and what is payable — clearly (founder's decision, 26 Nov 2026). */}
          {vendorMoney && booking.quotedPrice !== null && (booking.discountShare ?? 0) > 0 && (
            <dl className="mt-1 grid w-fit grid-cols-[auto_auto] gap-x-4 text-xs tabular-nums">
              <dt className="text-gray-500">Quoted</dt>
              <dd className="text-right text-gray-700">{money(booking.quotedPrice)}</dd>
              <dt className="text-gray-500">Discount</dt>
              <dd className="text-right text-gray-700">−{money(booking.discountShare ?? 0)}</dd>
              <dt className="font-semibold text-gray-900">Final payable</dt>
              <dd className="text-right font-semibold text-gray-900">{money(booking.agreedPrice)}</dd>
            </dl>
          )}
          {s === 'DECLINED' && booking.declineReason && <p className="mt-0.5 text-xs text-red-600">{booking.declineReason}</p>}
          {booking.payout && (
            <p className="mt-0.5 text-xs text-gray-400">
              Gross {money(booking.payout.grossAmount)}
              {commission ? ` · Commission ${money(booking.payout.commissionAmount)} (${booking.payout.commissionRate}%)` : ''} · Net {money(booking.payout.netAmount)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_TONE[s]}`}>{STATUS_LABEL[s]}</span>
          {booking.payout && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${PAYOUT_STATUS_COLORS[booking.payout.status]}`}>{PAYOUT_STATUS_LABELS[booking.payout.status]}</span>}
        </div>
      </div>

      {mode === 'idle' && s === 'PENDING_VENDOR_CONFIRMATION' && vendorMoney && (
        <p className="mt-2 text-xs text-gray-600">When they say yes (on a call or WhatsApp too), press <b>Confirmed</b> — then you can record any advance you paid them.</p>
      )}
      {mode === 'idle' && booking.workOrderNumber && vendorMoney && (
        <p className="mt-2 text-xs text-gray-600">Price fixed by work order {booking.workOrderNumber} — it can no longer be edited here.</p>
      )}
      {mode === 'idle' && (
        <div className="mt-2 flex flex-wrap gap-2">
          {s === 'PENDING_VENDOR_CONFIRMATION' && (
            <>
              <button type="button" disabled={busy} onClick={() => run(() => h.onConfirm(booking.id))} className={`${btn} bg-emerald-600 text-white disabled:opacity-40`}>{busy ? 'Saving…' : 'Confirmed'}</button>
              <button type="button" disabled={busy} onClick={() => setMode('declining')} className={ghost}>They declined</button>
            </>
          )}
          {/* Shaadi Shopping's own service (PR A correction): no vendor to rate on time, pay, or replace. */}
          {s === 'CONFIRMED' && <button type="button" disabled={busy} onClick={() => (ours ? run(() => h.onComplete(booking.id, true)) : setMode('completing'))} className={`${btn} bg-emerald-600 text-white disabled:opacity-40`}>Mark completed</button>}
          {/* "Calculate payout" retired 25 Nov 2026: payments are recorded one by one in "Vendors — money and work" below. */}
          {vendorMoney && booking.payout?.status === 'PENDING' && <button type="button" disabled={busy} onClick={markPaid} className={ghost}>Mark paid</button>}
          {/* Record payment where the team looks for it (26 Nov 2026): it opens this work's payment form in "Vendors — money and work". */}
          {vendorMoney && !ours && (s === 'CONFIRMED' || s === 'COMPLETED') && booking.payout?.status !== 'PAID' && (
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('vendor-money:record', { detail: booking.id }))} className={`${btn} border border-emerald-600 text-emerald-700`}>Record payment</button>
          )}
          {h.onEditServiceDetails && s !== 'COMPLETED' && <button type="button" onClick={() => setMode('details')} className={ghost}>Edit details</button>}
          {vendorMoney && canChange && !booking.workOrderNumber && <button type="button" onClick={() => { setPrice(String(booking.agreedPrice)); setMode('pricing'); }} className={ghost}>Edit price</button>}
          {vendorMoney && !ours && (canChange || s === 'DECLINED') && <button type="button" onClick={() => { setNewPrice(String(booking.agreedPrice)); setMode('replacing'); }} className={ghost}>Replace vendor</button>}
          {vendorMoney && (canChange || s === 'DECLINED') && <button type="button" onClick={() => setMode('cancelling')} className={`${btn} text-gray-500 hover:bg-gray-100`}>{ours ? 'Cancel service' : 'Cancel vendor'}</button>}
        </div>
      )}

      {mode === 'declining' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input aria-label="Why they declined" placeholder="Why did they decline?" value={reason} onChange={(e) => setReason(e.target.value)} className={`${input} min-w-0 flex-1`} />
          <button type="button" disabled={busy} onClick={() => done(() => h.onDecline(booking.id, reason.trim()))} className={`${btn} bg-red-600 text-white disabled:opacity-40`}>{busy ? 'Saving…' : 'Record decline'}</button>
          <button type="button" disabled={busy} onClick={back} className={`${btn} text-gray-500 hover:bg-gray-100`}>Back</button>
        </div>
      )}

      {mode === 'completing' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-700">Was {booking.vendorName} on time?</span>
          <button type="button" disabled={busy} onClick={() => done(() => h.onComplete(booking.id, true))} className={`${btn} bg-emerald-600 text-white disabled:opacity-40`}>{busy ? 'Saving…' : 'Yes, on time'}</button>
          <button type="button" disabled={busy} onClick={() => done(() => h.onComplete(booking.id, false))} className={ghost}>No, late</button>
          <button type="button" disabled={busy} onClick={back} className={`${btn} text-gray-500 hover:bg-gray-100`}>Back</button>
        </div>
      )}

      {mode === 'details' && h.onEditServiceDetails && (
        <ServiceDetailsForm
          booking={booking}
          functionId={functionId}
          functions={functions}
          busy={busy}
          onSave={(input) => done(() => (h.onEditServiceDetails as NonNullable<FunctionsHandlers['onEditServiceDetails']>)(booking.id, input))}
          onBack={back}
        />
      )}

      {mode === 'pricing' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="text-xs text-gray-500" htmlFor={`price-${booking.id}`}>Agreed price ₹</label>
          <input id={`price-${booking.id}`} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={`${input} w-32`} />
          <button type="button" disabled={busy || !valid(price)} onClick={() => done(() => h.onEditPrice(booking.id, amount(price)))} className={`${btn} bg-gray-900 text-white disabled:opacity-40`}>{busy ? 'Saving…' : 'Save price'}</button>
          <button type="button" disabled={busy} onClick={back} className={`${btn} text-gray-500 hover:bg-gray-100`}>Back</button>
        </div>
      )}

      {mode === 'cancelling' && (
        <div className="mt-2 grid grid-cols-1 gap-2">
          <p className="text-xs text-gray-600">{ours ? 'This service is no longer needed — it is taken off the wedding.' : `${booking.vendorName} is dropped and this service goes back to the list of things to assign. Nobody is messaged — tell the vendor yourself if needed.`}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Why cancel" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} className={`${input} min-w-0 flex-1`} />
            <button type="button" disabled={busy} onClick={() => done(() => h.onCancelVendor(booking.id, reason.trim()))} className={`${btn} bg-red-600 text-white disabled:opacity-40`}>{busy ? 'Saving…' : ours ? 'Cancel service' : 'Cancel vendor'}</button>
            <button type="button" disabled={busy} onClick={back} className={`${btn} text-gray-500 hover:bg-gray-100`}>{ours ? 'Keep it' : 'Keep them'}</button>
          </div>
        </div>
      )}

      {mode === 'replacing' && (
        <div className="mt-2 grid grid-cols-1 gap-2">
          <p className="text-xs text-gray-600">Pick the new vendor. {booking.vendorName} is cancelled and the new one waits for their yes.</p>
          <VendorPicker picked={picked} onPick={setPicked} onClear={() => setPicked(null)} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-gray-500" htmlFor={`new-price-${booking.id}`}>Agreed price ₹</label>
            <input id={`new-price-${booking.id}`} inputMode="numeric" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} className={`${input} w-32`} />
            <input aria-label="Why replace" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} className={`${input} min-w-0 flex-1`} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || !picked || !valid(newPrice)} onClick={() => done(() => h.onReplaceVendor(booking.id, { vendorId: (picked as VendorHit).id, agreedPrice: amount(newPrice), reason: reason.trim() }))} className={`${btn} bg-emerald-600 text-white disabled:opacity-40`}>{busy ? 'Saving…' : 'Replace vendor'}</button>
            <button type="button" disabled={busy} onClick={back} className={`${btn} text-gray-500 hover:bg-gray-100`}>Back</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function AddService({ onAdd, onCancel }: { onAdd: (vendorId: string, price: number) => Promise<void>; onCancel: () => void }) {
  const [picked, setPicked] = useState<VendorHit | null>(null);
  const [price, setPrice] = useState('');
  const { busy, error, run } = useAction();
  const amount = Number(price.replace(/,/g, ''));
  const ready = picked && Number.isInteger(amount) && amount > 0;
  return (
    <div className="grid grid-cols-1 gap-2 rounded-xl border border-dashed border-gray-300 p-3">
      <VendorPicker picked={picked} onPick={setPicked} onClear={() => setPicked(null)} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-gray-500" htmlFor="new-service-price">Agreed price ₹</label>
        <input id="new-service-price" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={`${input} w-32`} />
        <button type="button" disabled={busy || !ready} onClick={() => run(async () => { await onAdd((picked as VendorHit).id, amount); })} className={`${btn} bg-emerald-600 text-white disabled:opacity-40`}>{busy ? 'Saving…' : 'Add service'}</button>
        <button type="button" disabled={busy} onClick={onCancel} className={`${btn} text-gray-500 hover:bg-gray-100`}>Cancel</button>
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// Edit what a service is (PR A, 26 Nov 2026): its function, day, category and words. The price is not here — it changes only through
// "Edit price" before a work order, or "Adjust the amount" after. Once a work order is issued its function and day are what the vendor
// was sent, so they stay fixed here (cancel and re-issue to move the work).
function ServiceDetailsForm({ booking, functionId, functions, busy, onSave, onBack }: {
  booking: Booking;
  functionId: string | null;
  functions: FunctionChoice[];
  busy: boolean;
  onSave: (input: ServiceDetailsInput) => void;
  onBack: () => void;
}) {
  const [fnId, setFnId] = useState(functionId ?? '');
  const [day, setDay] = useState(dayOf(booking.serviceDate));
  const [category, setCategory] = useState(booking.serviceCategory ?? '');
  const [description, setDescription] = useState(booking.description ?? '');
  // Once a work order is issued its function and date are what the vendor was sent — they change only by re-issuing it.
  const [reissue, setReissue] = useState(false);
  const locked = !!booking.workOrderNumber && !reissue;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ weddingEventId: fnId || null, serviceDate: day || null, serviceCategory: category.trim() || null, description: description.trim() || null, ...(reissue ? { reissueWorkOrder: true } : {}) });
      }}
      className="mt-2 grid grid-cols-1 gap-2 rounded-lg bg-gray-50 p-3 sm:grid-cols-2"
    >
      <label className="grid gap-1 text-xs text-gray-600">Function
        <select aria-label="Function" value={fnId} disabled={locked} onChange={(e) => setFnId(e.target.value)} className={input}>
          <option value="">Not part of a function</option>
          {functions.map((f) => <option key={f.id} value={f.id}>{f.name}{dateWords(f.date) ? ` · ${dateWords(f.date)}` : ''}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs text-gray-600">Date
        <input aria-label="Date" type="date" value={day} disabled={locked} onChange={(e) => setDay(e.target.value)} className={input} />
      </label>
      <label className="grid gap-1 text-xs text-gray-600">Category
        <input aria-label="Category" value={category} maxLength={60} onChange={(e) => setCategory(e.target.value)} placeholder={booking.vendorCategory || 'e.g. Food, Hall, Decoration'} className={input} />
      </label>
      <label className="grid gap-1 text-xs text-gray-600">Description
        <input aria-label="Description" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Food (B + L) for 11 Dec" className={input} />
      </label>
      {booking.workOrderNumber && (
        <div className="grid gap-1 text-xs text-gray-600 sm:col-span-2">
          {locked && <p>Function and date are fixed by work order {booking.workOrderNumber} — the vendor was sent them.</p>}
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={reissue} onChange={(e) => setReissue(e.target.checked)} />
            <span>Re-issue the work order: cancel {booking.workOrderNumber} (kept in the history) and issue a new one with these details — same vendor, same amount. Not possible once a payment or adjustment is recorded on it.</span>
          </label>
          {reissue && <p className="font-medium text-amber-800">Send the vendor the new work order after saving.</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" disabled={busy} className={`${btn} bg-gray-900 text-white disabled:opacity-40`}>{busy ? 'Saving…' : reissue ? 'Save & re-issue' : 'Save details'}</button>
        <button type="button" disabled={busy} onClick={onBack} className={`${btn} text-gray-500 hover:bg-gray-100`}>Back</button>
      </div>
    </form>
  );
}
