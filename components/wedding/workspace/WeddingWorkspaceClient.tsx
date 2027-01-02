'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Timeline from '@/components/crm/workspace/Timeline';
import WeddingTasks, { type NewTask, type TaskPatch } from '@/components/wedding/plan/WeddingTasks';
import VendorsToSortOut, { type AssignInput } from '@/components/wedding/plan/VendorsToSortOut';
import VendorQuotationsPanel from './VendorQuotationsPanel';
import type { StaffMember } from '@/components/wedding/plan/CoordinatorPicker';
import ControlRoomHeader from '@/components/wedding/control-room/ControlRoomHeader';
import Overview, { NoMoneyAccess } from '@/components/wedding/control-room/Overview';
import { FULL_MONEY, WorkspaceMoneyProvider } from './MoneyContext';
import WeddingReviews from '@/components/wedding/workspace/WeddingReviews';
import ControlRoomTabs, { isTabKey, type TabKey } from '@/components/wedding/control-room/ControlRoomTabs';
import { buildControlRoom } from '@/lib/wedding/controlRoom';
import type { ActionTarget } from '@/lib/wedding/stage';
import CoupleCard from './CoupleCard';
import CoupleSignInCard from '@/components/vivah-os/CoupleSignInCard';
import FunctionsPanel from '@/components/wedding/functions/FunctionsPanel';
import FoodMenusPanel from '@/components/food/FoodMenusPanel';
import CoupleVendorRequests from '@/components/wedding/functions/CoupleVendorRequests';
import CouplePlanPanel from '@/components/wedding/functions/CouplePlanPanel';
import VendorMoneyPanel from '@/components/wedding/functions/VendorMoneyPanel';
import type { FunctionPayload } from '@/components/wedding/functions/FunctionForm';
import TimelineMilestones from './TimelineMilestones';
import Documents from './Documents';
import Finance from './Finance';
import type { PaymentResult, RecordPaymentInput } from '@/components/money/AgreementCard';
import type { WeddingWorkspace, WeddingStatus, MilestoneStatus } from './types';
import ServiceRequirements from './ServiceRequirements';
import Approvals from './Approvals';
import InvitationRsvpBox from '@/components/wedding/workspace/InvitationRsvpBox';
import GuestRsvp from './GuestRsvp';
import SsPlanningCard from './SsPlanningCard';
import type { ServiceDetailsInput } from '@/components/wedding/functions/FunctionsPanel';
import { eventDisplayName } from '@/lib/wedding/eventNames';

type Approval = {
  id: string; subjectType: string; title: string | null; description: string | null; amount: number | null;
  deadline: string | null; status: string; clientComment: string | null;
  weddingEvent: { id: string; label: string | null; type: string } | null;
};

// The tab in the address (?tab=money), so a link or a refresh lands where you were.
function readTab(): TabKey {
  if (typeof window === 'undefined') return 'overview';
  const t = new URLSearchParams(window.location.search).get('tab');
  return isTabKey(t) ? t : 'overview';
}

async function postJsonData<T = unknown>(url: string, body: unknown, method: 'POST' | 'PATCH' | 'DELETE' = 'POST'): Promise<T> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'DELETE' ? undefined : JSON.stringify(body) });
  const payload = await res.json();
  if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Request failed');
  return payload.data as T;
}
async function postJson(url: string, body: unknown, method: 'POST' | 'PATCH' | 'DELETE' = 'POST') {
  await postJsonData(url, body, method);
}

// Same Workspace Loader philosophy as LeadWorkspaceClient.tsx: one aggregate
// GET, every mutation just reloads it. Timeline/TaskPanel/InsightsPanel are
// reused directly from components/crm/workspace/ — their shapes
// (WorkspaceActivity/WorkspaceTask/WorkspaceInsight) already match what this
// Workspace needs, no reason to duplicate them.
export default function WeddingWorkspaceClient({ id }: { id: string }) {
  const [workspace, setWorkspace] = useState<WeddingWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [tab, setTab] = useState<TabKey>(readTab);
  const [staff, setStaff] = useState<StaffMember[]>([]);

  const basePath = `/api/weddings/${id}`;

  // Returns the reload's promise, so an action can stay on "Saving…" until the screen shows the refreshed result.
  const load = useCallback((): Promise<void> => {
    setLoading(true);
    return fetch(`${basePath}/workspace`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok || !body.success) throw new Error(body.error ?? 'Failed to load');
        setWorkspace(body.data);
        fetch(`${basePath}/approvals`).then((r) => r.json()).then((approvalBody) => {
          if (approvalBody.success) setApprovals(approvalBody.data);
        });
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [basePath]);

  useEffect(() => {
    const timeout = setTimeout(load, 0);
    return () => clearTimeout(timeout);
  }, [load]);

  // The team, for the coordinator picker and task owners (the same list the lead pages use).
  useEffect(() => {
    const timeout = setTimeout(() => {
      fetch('/api/crm/sales-reps').then((r) => r.json()).then((body) => { if (body.success) setStaff(body.data); }).catch(() => undefined);
    }, 0);
    return () => clearTimeout(timeout);
  }, []);

  const addNote = async (detail: string) => {
    await postJson(`${basePath}/notes`, { detail });
    load();
  };
  const addTask = async (task: NewTask) => {
    await postJson(`${basePath}/tasks`, task);
    await load();
  };
  const updateTask = async (taskId: string, patch: TaskPatch) => {
    await postJson(`${basePath}/tasks/${taskId}`, patch, 'PATCH');
    await load();
  };
  const assignCoordinator = async (coordinatorId: string | null) => {
    await postJson(`${basePath}/coordinator`, { coordinatorId }, 'PATCH');
    await load();
  };
  const confirmVendor = async (vbId: string) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}`, { status: 'CONFIRMED' }, 'PATCH');
    await load();
  };
  const declineVendor = async (vbId: string, declineReason: string) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}`, { status: 'DECLINED', declineReason: declineReason || undefined }, 'PATCH');
    await load();
  };
  const assignVendor = async (input: AssignInput) => {
    await postJson(`${basePath}/vendor-bookings`, input);
    await load();
  };
  const transitionStatus = async (toStatus: WeddingStatus) => {
    await postJson(`${basePath}/status`, { toStatus }, 'PATCH');
    load();
  };
  const addFunction = async (payload: FunctionPayload) => {
    await postJson(`${basePath}/functions`, payload);
    await load();
  };
  const updateFunction = async (functionId: string, payload: FunctionPayload) => {
    await postJson(`${basePath}/functions/${functionId}`, payload, 'PATCH');
    await load();
  };
  const deleteFunction = async (functionId: string) => {
    await postJson(`${basePath}/functions/${functionId}`, undefined, 'DELETE');
    await load();
  };
  const completeVendor = async (vbId: string, onTimeService: boolean) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}`, { status: 'COMPLETED', onTimeService }, 'PATCH');
    await load();
  };
  const cancelVendor = async (vbId: string, reason: string) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}/cancel`, { reason });
    await load();
  };
  const replaceVendor = async (vbId: string, input: { vendorId: string; agreedPrice: number; reason: string }) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}/replace`, input);
    await load();
  };
  const editVendorPrice = async (vbId: string, agreedPrice: number) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}`, { agreedPrice }, 'PATCH');
    await load();
  };
  const editServiceDetails = async (vbId: string, input: ServiceDetailsInput) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}/details`, input, 'PATCH');
    await load();
  };
  const addService = async (weddingEventId: string, vendorId: string, agreedPrice: number) => {
    await postJson(`${basePath}/vendor-bookings`, { weddingEventId, vendorId, agreedPrice });
    await load();
  };
  // A quoted service nobody wants any more: its "assign a vendor" task is cancelled, so it stops waiting.
  const removeService = async (taskId: string) => {
    await postJson(`${basePath}/tasks/${taskId}`, { status: 'CANCELLED' }, 'PATCH');
    await load();
  };
  // Payouts stay here, unchanged, until the Money tab work gives them one proper home.
  const calculatePayout = async (vbId: string) => {
    await postJson(`${basePath}/vendor-bookings/${vbId}/payout`, {});
    await load();
  };
  const markPayoutPaid = async (payoutId: string) => {
    await postJson(`${basePath}/payouts/${payoutId}`, { status: 'PAID' }, 'PATCH');
    await load();
  };
  // Money v1: money received against the wedding's agreement — applied to the advance invoice first, the rest to the balance.
  const recordAgreementPayment = async (input: RecordPaymentInput): Promise<PaymentResult> => {
    const result = await postJsonData<PaymentResult>(`${basePath}/payments`, input);
    await load();
    return result;
  };
  const generatePaymentLink = async (invoiceId: string) => {
    await postJson(`${basePath}/invoices/${invoiceId}/payment-link`, {});
    load();
  };
  const issueInvoice = async (invoiceId: string) => {
    await postJson(`${basePath}/invoices/${invoiceId}/issue`, {});
    load();
  };
  const createBalanceInvoice = async () => {
    await postJson(`${basePath}/invoices/balance`, {});
    load();
  };
  const recordPayment = async (invoiceId: string, input: { amount: number; method: string; reference?: string }) => {
    await postJson(`${basePath}/invoices/${invoiceId}/payments`, input);
    load();
  };
  const updateMilestoneStatus = async (milestoneId: string, status: MilestoneStatus) => {
    await postJson(`${basePath}/milestones/${milestoneId}`, { status }, 'PATCH');
    load();
  };
  const saveCouple = async (input: { brideName?: string; groomName?: string; bridePhone?: string; groomPhone?: string }) => {
    await postJson(`${basePath}/couple`, input, 'PATCH');
    await load();
  };

  const saveEventType = async (eventType: string) => {
    await postJson(`${basePath}/event-type`, { eventType });
    load();
  };

  const view = useMemo(() => (workspace ? buildControlRoom(workspace) : null), [workspace]);
  // A dot on the tabs where something needs attention — the same list as "Needs attention" on the Overview.
  const attention = useMemo(() => {
    const counts: Partial<Record<TabKey, number>> = {};
    for (const a of view?.attention ?? []) if (a.target !== 'overview') counts[a.target as ActionTarget & TabKey] = (counts[a.target as ActionTarget & TabKey] ?? 0) + 1;
    return counts;
  }, [view]);
  const changeTab = (next: TabKey) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === 'overview') url.searchParams.delete('tab'); else url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url);
    window.scrollTo({ top: 0 });
  };

  if (loading && !workspace) {
    return <div className="p-6 max-w-6xl mx-auto text-center text-gray-400 text-sm">Loading…</div>;
  }
  if (error || !workspace || !view) {
    return <div className="p-6 max-w-6xl mx-auto text-center text-red-500 text-sm">{error ?? 'Not found'}</div>;
  }

  // What of this wedding's money this person may see — the API trims the data; the screens show notes in its place.
  const money = workspace.money ?? FULL_MONEY;

  return (
    <WorkspaceMoneyProvider value={money}>
    <div className="mx-auto max-w-6xl space-y-4 p-3 sm:p-6">
      <ControlRoomHeader view={view} staff={staff} coordinatorId={workspace.wedding.coordinatorId ?? null} onAssignCoordinator={assignCoordinator} onTransition={transitionStatus} />

      <ControlRoomTabs active={tab} attention={attention} onChange={changeTab} />

      {tab === 'overview' && <Overview view={view} staff={staff} coordinatorId={workspace.wedding.coordinatorId ?? null} onAssignCoordinator={assignCoordinator} onOpen={(target) => changeTab(target === 'overview' ? 'overview' : (target as TabKey))} onTransition={transitionStatus} />}
      {/* Roadmap 1.4: after the wedding — ask for reviews, then publish or hide them. */}
      {tab === 'overview' && workspace.wedding.status === 'COMPLETED' && <div className="mt-4"><WeddingReviews weddingId={id} coupleName={eventDisplayName(workspace.couple, workspace.wedding.customerName)} /></div>}

      {tab === 'plan' && (
        <div className="space-y-4">
          <VendorsToSortOut rows={view.vendors} onConfirm={confirmVendor} onDecline={declineVendor} onAssign={assignVendor} onRemove={removeService} />
          <WeddingTasks tasks={workspace.tasks} events={workspace.events} staff={staff} coordinatorId={workspace.wedding.coordinatorId ?? null} onAdd={addTask} onUpdate={updateTask} />
          {workspace.timeline.length > 0 && <TimelineMilestones milestones={workspace.timeline} onUpdateStatus={updateMilestoneStatus} />}
          <Approvals weddingId={id} events={workspace.events} approvals={approvals} onChange={load} />
        </div>
      )}

      {tab === 'functions' && (
        <div className="space-y-4">
          {/* The staff wedding page only shows Shaadi Shopping's own weddings (/admin works as Shaadi Shopping) */}
          <SsPlanningCard events={workspace.events} coordinatorName={workspace.wedding.coordinatorName} />
          <FunctionsPanel
            events={workspace.events}
            servicesWithoutFunction={workspace.servicesWithoutFunction ?? []}
            unassigned={view.vendors.filter((r) => r.state === 'unassigned')}
            defaultCity={workspace.wedding.city}
            onAddFunction={addFunction}
            onUpdateFunction={updateFunction}
            onDeleteFunction={deleteFunction}
            onConfirm={confirmVendor}
            onDecline={declineVendor}
            onComplete={completeVendor}
            onCancelVendor={cancelVendor}
            onReplaceVendor={replaceVendor}
            onEditPrice={editVendorPrice}
            onEditServiceDetails={editServiceDetails}
            onAddService={addService}
            onAssign={assignVendor}
            onRemoveService={removeService}
            onCalculatePayout={calculatePayout}
            onMarkPayoutPaid={markPayoutPaid}
            functionDecisionBase={`${basePath}/functions`}
            onRefresh={load}
          />
          {/* The client's food menu (2 Jan 2027): this client's numbers, what they chose, confirm and print */}
          <FoodMenusPanel base={`/api/weddings/${id}/food`} client={eventDisplayName(workspace.couple, workspace.wedding.customerName, workspace.wedding.weddingNumber)} />
          {/* Vendor quotations (PR B part 2, 2 Dec 2026): per-service rates with the vendor, on a private link */}
          <VendorQuotationsPanel weddingId={id} onChanged={load} />
          {/* Vendors — money and work (25 Nov 2026): owed, paid, left, work status; payments recorded one by one */}
          <VendorMoneyPanel weddingId={id} refreshKey={workspace.events.reduce((n, e) => n + e.vendorBookings.length, workspace.servicesWithoutFunction?.length ?? 0)} />
          <ServiceRequirements events={workspace.events} servicesWithoutFunction={workspace.servicesWithoutFunction ?? []} unassigned={view.vendors.filter((r) => r.state === 'unassigned')} />
          {/* Client OS → Vendors (22 Nov 2026): quotes the couple asked for, and the vendors they hired themselves */}
          <CoupleVendorRequests weddingId={id} />
          {/* Client OS → Checklist & Budget (25 Nov 2026): the couple's own, read-only here */}
          <CouplePlanPanel weddingId={id} />
        </div>
      )}

      {tab === 'money' && money.access === 'none' && <NoMoneyAccess />}
      {tab === 'money' && money.access === 'read' && (
        <p role="note" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          View only — you owned this lead, so you can follow its payments. The coordinator or the founder makes any change.
        </p>
      )}
      {/* A disabled fieldset greys out every button and field inside while keeping the figures readable. */}
      {tab === 'money' && money.access !== 'none' && <fieldset disabled={money.access === 'read'} className="contents"><Finance weddingId={id} finance={workspace.finance} functions={workspace.events.map((e) => ({ id: e.id, label: e.label || e.type }))} onGeneratePaymentLink={generatePaymentLink} onIssueInvoice={issueInvoice} onCreateBalanceInvoice={createBalanceInvoice} onRecordPayment={recordPayment} onRecordAgreementPayment={recordAgreementPayment} onMoneyChanged={load} printFor={{ coupleName: eventDisplayName(workspace.couple, workspace.wedding.customerName, 'Client'), weddingNumber: workspace.wedding.weddingNumber, weddingDate: workspace.wedding.primaryDate, eventType: workspace.wedding.weddingType }} /></fieldset>}

      {tab === 'people' && (
        <div className="space-y-4">
          <CoupleCard key={`${workspace.couple?.brideName}|${workspace.couple?.groomName}|${workspace.wedding.weddingType}`} couple={workspace.couple} onSave={saveCouple} eventType={workspace.wedding.weddingType} onSaveEventType={saveEventType} enquiredBy={{ name: workspace.wedding.enquiredByName ?? workspace.wedding.customerName, phone: workspace.wedding.customerPhone ?? null }} />
          <CoupleSignInCard apiPath={`${basePath}/couple-login`} coupleName={workspace.couple?.brideName ?? undefined} />
          <InvitationRsvpBox weddingId={id} />
          <GuestRsvp weddingId={id} events={workspace.events} initialGuests={workspace.guests} inviteFrom={[workspace.couple?.brideName, workspace.couple?.groomName].filter(Boolean).join(' & ') || null} eventType={workspace.wedding.weddingType} />
        </div>
      )}

      {tab === 'files' && (
        <div className="space-y-4">
          <Documents documents={workspace.documents} />
          <Timeline activities={workspace.activity} onAddNote={addNote} />
        </div>
      )}
    </div>
    </WorkspaceMoneyProvider>
  );
}
