'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SourceType } from '@/components/crm/types';
import type { LeadWorkspace } from './types';
import { useRouter } from 'next/navigation';
import LeadWorkspaceHeader from './LeadWorkspaceHeader';
import DeleteLead from '@/components/crm/DeleteLead';
import type { StageTransitionInput } from './StageControl';
import AgreementPanel from './AgreementPanel';
import type { AgreementMoneyView } from '@/lib/commercial/view';
import ConvertToWeddingDialog, { type ConvertToWeddingInput } from './ConvertToWeddingDialog';
import ClientCard from './ClientCard';
import VendorInterestPanel from './VendorInterestPanel';
import Timeline from './Timeline';
import TaskPanel from './TaskPanel';
import InsightsPanel from './InsightsPanel';
import QuotationPanel, { type QuotationPanelHandle } from './QuotationPanel';
import { consultationQuotationPrefill } from './quotationPrefill';
import WhatsAppCard from './WhatsAppCard';
import { JourneyStepper, NextActionCard } from './JourneyParts';
import InvoicesBox from './InvoicesBox';
import PrepareEventBox from './PrepareEventBox';
import CoupleSignInCard from '@/components/vivah-os/CoupleSignInCard';
import { AcceptDialog, BookingDialog, ComeBackDialog, ConfirmBookingDialog, DeclineDialog, EditDetailsDialog, NotProceedingDialog, type EditDetailsValues } from './JourneyDialogs';
import { useQuotations } from './useQuotations';
import {
  bookingChip,
  deriveJourney,
  journeySteps,
  nextAction,
  pickCurrentQuotation,
  quotationChip,
  type SecondaryActionId,
} from '@/lib/crm/leadJourney';
import { describeLostReason, toStageReason, type NotProceedingKey } from '@/lib/crm/notProceeding';
import { eventDateWords } from '@/lib/crm/eventDate';
import { serviceLabel } from '@/lib/serviceLabels';
import { journeyMessage, whatsappUrl } from '@/lib/crm/journeyMessage';
import { buildFollowUpMessage, buildQuotationShareMessage, formatQuoteDate } from '@/lib/quotation/message';
import {
  CONFIRMED_NOTICE,
  FOLLOW_UP_SENT_NOTE,
  NOT_YET_NOTICE,
  pendingPrompt,
  pendingStillValid,
  startPending,
  type PendingSend,
} from '@/lib/crm/whatsappConfirm';
import SendConfirmBar from './SendConfirmBar';
import VendorEnquiriesPanel from './VendorEnquiriesPanel';
import SendToVenuePanel from './SendToVenuePanel';

async function postJson(url: string, body: unknown, method: 'POST' | 'PATCH' = 'POST') {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const payload = await res.json();
  if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Request failed');
}

const CHANNEL_LABEL: Record<string, string> = { WHATSAPP: 'WhatsApp', PHONE: 'phone', IN_PERSON: 'in person', OTHER: 'another channel', ONLINE: 'the proposal link (online)' };
type Dialog = 'accept' | 'decline' | 'booking' | 'confirm' | 'not-proceeding' | 'convert' | 'edit' | 'come-back' | null;

export default function LeadWorkspaceClient({ sourceType, id }: { sourceType: SourceType; id: string }) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<LeadWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [editNonce, setEditNonce] = useState(0); // the quotation card starts fresh after Edit details, never on the old lines
  const [showReason, setShowReason] = useState(false);
  // Deleting a lead is the founder's alone (the server refuses everyone else); only the founder is shown the option.
  const [isFounder, setIsFounder] = useState(false);
  useEffect(() => {
    fetch('/api/admin/me')
      .then((r) => r.json())
      .then((d) => setIsFounder(d.role === 'super_admin'))
      .catch(() => {});
  }, []);
  const [followUps, setFollowUps] = useState(0);
  // WhatsApp was opened (or the message copied) and we are waiting for the operator to say they pressed Send.
  const [pendingSend, setPendingSend] = useState<PendingSend | null>(null);
  // The client link made by "Share quotation on WhatsApp". The server keeps only its hash, so the URL is known in this tab only.
  const [shareLink, setShareLink] = useState<{ quotationId: string; url: string } | null>(null);
  // Blocks a second click while the first share is still on its way (the server also refuses a second share of the same quote).
  const sharingRef = useRef(false);
  // Money v1: where the accepted quotation's confirmation payment stands, reported by the agreement card; and a counter that reopens
  // the card with its payment form open when the Next action is "Record payment".
  const [money, setMoney] = useState<AgreementMoneyView | null>(null);
  const [payNonce, setPayNonce] = useState(0);
  const agreementAnchor = useRef<HTMLDivElement>(null);
  const panelRef = useRef<QuotationPanelHandle>(null);
  const quoteAnchor = useRef<HTMLDivElement>(null);

  const basePath = `/api/crm/leads/${sourceType}/${id}`;

  // Returns the reload's promise so a caller can wait for the authoritative result before it tells the operator it is done.
  const load = useCallback((): Promise<void> => {
    setLoading(true);
    return fetch(basePath)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok || !body.success) throw new Error(body.error ?? 'Failed to load');
        setWorkspace(body.data);
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [basePath]);

  // Deferred via setTimeout (matching CrmDashboardClient.tsx's fetchLeads
  // pattern) so the fetch-triggering setState isn't called synchronously
  // within the effect body itself (react-hooks/set-state-in-effect).
  useEffect(() => {
    const timeout = setTimeout(load, 0);
    return () => clearTimeout(timeout);
  }, [load]);

  const quotesApi = useQuotations({ sourceType, sourceId: id, onChanged: load });
  const current = useMemo(() => pickCurrentQuotation(quotesApi.quotations), [quotesApi.quotations]);

  // Each panel fails independently (per the plan) since the aggregate GET
  // succeeds/fails as one unit and every mutation just reloads that same
  // aggregate — no separate per-panel fetch to go stale or fail alone.
  const addNote = async (detail: string) => {
    await postJson(`${basePath}/notes`, { detail });
    load();
  };
  const addTask = async (title: string) => {
    await postJson(`${basePath}/tasks`, { title });
    load();
  };
  const completeTask = async (taskId: string, status: 'DONE' | 'CANCELLED') => {
    await postJson(`${basePath}/tasks/${taskId}`, { status }, 'PATCH');
    load();
  };
  const transitionStage = async (input: StageTransitionInput) => {
    await postJson(`${basePath}/stage`, input, 'PATCH');
    load();
  };
  const assign = async (assignedToId: string | null) => {
    await postJson(`${basePath}/assign`, { assignedToId }, 'PATCH');
    load();
  };
  // Navigates straight into the new Workspace on success rather than
  // reloading this now-locked one — there's nothing left to do here.
  const convert = async (input: ConvertToWeddingInput) => {
    const res = await fetch(`${basePath}/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const payload = await res.json();
    if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Could not create the event');
    router.push(`/admin/weddings/${payload.data.id}`);
  };

  // Only the initial load blanks the page — a mutation-triggered reload
  // (add note/task, complete task) keeps the current content visible and
  // swaps it in place once the refetch resolves, instead of flashing back
  // to a bare "Loading…" state (which, combined with every /admin page
  // still rendering the public Navbar/Footer, was jumping the scroll
  // position to the footer on every note/task submit).
  if (loading && !workspace) {
    return <div className="p-6 max-w-6xl mx-auto text-center text-gray-400 text-sm">Loading…</div>;
  }
  if (error || !workspace) {
    return <div className="p-6 max-w-6xl mx-auto text-center text-red-500 text-sm">{error ?? 'Not found'}</div>;
  }

  const { subject, customer, weddingDetails } = workspace;
  const customerName = customer.name ?? customer.phone;
  const state = deriveJourney({ pipelineStage: subject.pipelineStage, hasWedding: !!subject.wedding, quotation: current, sourceType: subject.sourceType });
  const eventDate = eventDateWords(weddingDetails.date);
  const eventType = weddingDetails.type ?? null; // the event the customer enquired for — every message names it
  const sentOn = current?.sentAt ? formatQuoteDate(current.sentAt) : null;
  const acceptedOn = current?.acceptedAt ? formatQuoteDate(current.acceptedAt) : null;
  const acceptedVia = current?.acceptedChannel ? CHANNEL_LABEL[current.acceptedChannel] ?? current.acceptedChannel : null;
  const lost = describeLostReason(subject.lostReason, subject.lostReasonDetail);
  const closedReason = subject.pipelineStage === 'LOST' ? [lost.label, lost.detail].filter(Boolean).join(' — ') : current?.booking?.status === 'CLOSED' ? 'The booking was closed' : null;
  const weddingNumber = subject.wedding?.weddingNumber ?? null;
  const busy = quotesApi.busyId !== null;
  const canSend = !!current && current.status === 'DRAFT' && current.items.length > 0 && !!current.validUntil && new Date(current.validUntil).getTime() > new Date().getTime();

  // The agreement card is shown for an accepted quotation until the wedding exists.
  const showAgreement = !!current && current.status === 'ACCEPTED' && !subject.wedding && state !== 'NOT_PROCEEDING' && state !== 'BOOKING_CONFIRMED';
  const action = nextAction(state, {
    canComeBack: sourceType !== 'LEAD' && current?.status === 'ACCEPTED' && !subject.wedding && !subject.archivedAt,
    sourceType,
    customerName,
    canSend,
    sentOn,
    validUntil: current?.validUntil ? formatQuoteDate(current.validUntil) : null,
    acceptedOn,
    acceptedVia,
    weddingNumber,
    closedReason,
    followUps,
    changesRequestedOn: (current?.status === 'SENT' || current?.status === 'READY_TO_SHARE') && current.changesRequestedAt ? formatQuoteDate(current.changesRequestedAt) : null,
    money: showAgreement && money ? { ready: money.state === 'CONFIRMED', remaining: money.remaining, required: money.confirmationAmount, percent: money.confirmationPercent } : null,
  });
  const steps = journeySteps(state, current, {
    enquiryOn: formatQuoteDate(subject.createdAt),
    sentOn,
    acceptedOn,
    acceptedVia: acceptedVia ? acceptedVia.charAt(0).toUpperCase() + acceptedVia.slice(1) : null,
    weddingNumber,
  });
  const knownShareUrl = shareLink && current && shareLink.quotationId === current.id ? shareLink.url : null;
  const message = journeyMessage(state, { quotation: current, customerName, eventDate, eventType, sentOn, weddingNumber, shareUrl: knownShareUrl });
  const canOpenWhatsApp = whatsappUrl(customer.phone, '') !== null;
  // Changes whenever the linked vendors may have changed, so the vendor-availability card reloads (04-vendor-os.md §9).
  const vendorLinkKey = [
    ...(quotesApi.quotations ?? []).map((q) => `${q.id}:${q.status}:${q.items.map((i) => `${i.vendorId ?? '-'}x${i.quantity}@${i.eventDate ?? ''}`).join(',')}`),
    ...workspace.consultationVendorSelections.map((s) => `${s.serviceKey}=${s.vendorId}`),
    `${weddingDetails.date}/${weddingDetails.guestCount}`,
  ].join('|');

  const scrollToQuote = () => quoteAnchor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // ---- what the buttons do (each one only calls an existing route) ----------------------------------------------------

  // Sending is two steps (lib/crm/whatsappConfirm.ts): open WhatsApp — which records NOTHING — then the operator confirms
  // they pressed Send. Only that confirmation marks the quote as sent (or logs the follow-up).
  const quoteText = current && knownShareUrl ? buildQuotationShareMessage({ customerName, eventDate, eventType, quotationNumber: current.quotationNumber, url: knownShareUrl }) : null;
  const followUpText = current ? buildFollowUpMessage(current, customerName, sentOn) : null;
  const activePending = pendingStillValid(pendingSend, current, pendingSend?.kind === 'quote' ? quoteText : followUpText) ? pendingSend : null;

  // Opens WhatsApp with the text (synchronously, before any await, so the browser allows the tab); if that isn't possible,
  // copies the text instead. Returns how the message went out to the operator, or null if neither worked.
  const openOrCopy = async (text: string): Promise<PendingSend['via'] | null> => {
    const url = whatsappUrl(customer.phone, text);
    const win = url ? window.open('about:blank', '_blank') : null;
    if (win && url) {
      win.opener = null;
      win.location.href = url;
      return 'whatsapp';
    }
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      return null;
    }
  };

  const openForConfirmation = async (kind: PendingSend['kind'], text: string | null) => {
    if (!current || !text) return;
    const via = await openOrCopy(text);
    if (!via) {
      quotesApi.setNotice('Could not open WhatsApp or copy the message — select the message text and copy it yourself. Nothing was marked as sent.');
      return;
    }
    const pending = startPending(kind, current.id, text, via);
    setPendingSend(pending);
    quotesApi.setNotice(pendingPrompt(pending).opened);
  };

  // "Share quotation on WhatsApp" (20 Nov 2026). 'new': DRAFT → READY_TO_SHARE with a new client link. 'again': a new link for a
  // quote that is already ready to share (the earlier one keeps working). Then WhatsApp opens with the short message — or, when
  // that is not possible, the message is copied. Nothing here marks the quote as sent: staff confirm that afterwards.
  const shareQuote = async (mode: 'new' | 'again', how: 'open' | 'copy') => {
    if (!current || sharingRef.current) return;
    sharingRef.current = true;
    // Opened before any await, so the browser still treats it as the click's own tab and does not block it.
    const win = how === 'open' && whatsappUrl(customer.phone, '') ? window.open('about:blank', '_blank') : null;
    try {
      const payload = await quotesApi.act(current.id, mode === 'new' ? '/share' : '/customer-link');
      const url: string | undefined = mode === 'new' ? payload?.url : payload?.data?.url;
      if (!payload || !url) {
        win?.close();
        return;
      }
      setShareLink({ quotationId: current.id, url });
      const text = buildQuotationShareMessage({ customerName, eventDate, eventType, quotationNumber: current.quotationNumber, url });
      const waUrl = whatsappUrl(customer.phone, text);
      if (win && waUrl) {
        win.opener = null;
        win.location.href = waUrl;
        quotesApi.setNotice('WhatsApp opened with the quotation link. Press Send there, then confirm here — it is not marked as sent until you do.');
        return;
      }
      win?.close();
      try {
        await navigator.clipboard.writeText(text);
        quotesApi.setNotice('Message with the quotation link copied — paste it into WhatsApp and send it, then confirm here.');
      } catch {
        quotesApi.setNotice('The quotation link is ready — copy the message from the preview, send it on WhatsApp, then confirm here.');
      }
    } finally {
      sharingRef.current = false;
    }
  };
  const sendQuote = () => shareQuote('new', 'open');
  // "Yes, it's sent" for a quote that is ready to share: only now is it SENT.
  const confirmShared = async () => {
    if (!current || current.status !== 'READY_TO_SHARE') return;
    const done = await quotesApi.act(current.id, '/send', undefined, CONFIRMED_NOTICE.quote);
    if (done) setShareLink(null);
  };
  // "Not sent — back to draft": the quote can be changed again and its unsent link is discarded.
  const notSent = async () => {
    if (!current || current.status !== 'READY_TO_SHARE') return;
    const done = await quotesApi.act(current.id, '/share', undefined, 'Not sent. The quote is a draft again and its link no longer works.', 'DELETE');
    if (done) setShareLink(null);
  };

  // "Yes, it's sent": only now is anything recorded.
  const confirmPending = async () => {
    if (!activePending || !current) return;
    if (activePending.kind === 'quote') {
      const done = await quotesApi.act(current.id, '/send', undefined, CONFIRMED_NOTICE.quote);
      if (done) setPendingSend(null);
      return;
    }
    try {
      await addNote(FOLLOW_UP_SENT_NOTE);
      setFollowUps((n) => n + 1);
      setPendingSend(null);
      quotesApi.setNotice(CONFIRMED_NOTICE['follow-up']);
    } catch (e) {
      quotesApi.setLoadError((e as Error).message);
    }
  };
  const notYet = () => {
    if (activePending) quotesApi.setNotice(NOT_YET_NOTICE[activePending.kind]);
    setPendingSend(null);
  };
  // Fallback when the operator already sent the quote but the confirm bar is gone (e.g. the page was reloaded).
  const markSent = async () => {
    if (!current || current.status !== 'DRAFT') return;
    if (!window.confirm('Mark this quote as sent? Only do this if you have already sent it to the customer yourself.')) return;
    const done = await quotesApi.act(current.id, '/send', undefined, CONFIRMED_NOTICE.quote);
    if (done) setPendingSend(null);
  };

  const followUp = async () => {
    await openForConfirmation('follow-up', followUpText);
  };

  // Revise = make an editable copy of the quote, then open it so the prices can be changed straight away.
  const reviseQuote = async () => {
    if (!current) return;
    const done = await quotesApi.act(current.id, '/revise', undefined, 'Revision created. Change the prices below, add a valid-until date, then send it.');
    if (done?.data) {
      panelRef.current?.editRevision(done.data);
      scrollToQuote();
    }
  };

  const sendJourneyMessage = () => {
    if (!message) return;
    if (message.kind === 'follow-up') return void followUp();
    if (message.kind === 'quote') return void shareQuote(state === 'READY_TO_SHARE' ? 'again' : 'new', 'open');
    const url = whatsappUrl(customer.phone, message.text);
    if (url) window.open(url, '_blank', 'noopener');
  };
  const copyMessage = async () => {
    if (!message) return;
    // A quote message is only worth copying with its real link: make one first (a draft), or a new one if this tab lost it.
    if (message.kind === 'quote' && (state === 'DRAFT' || !knownShareUrl)) return void shareQuote(state === 'DRAFT' ? 'new' : 'again', 'copy');
    try {
      await navigator.clipboard.writeText(message.text);
      quotesApi.setNotice('Message copied — paste it into WhatsApp.');
    } catch {
      quotesApi.setNotice('Could not copy automatically — select the text and copy it.');
    }
  };

  const onPrimary = async () => {
    switch (action.id) {
      case 'create-quote':
        panelRef.current?.startCreate();
        scrollToQuote();
        break;
      case 'finish-quote':
        panelRef.current?.startEdit();
        scrollToQuote();
        break;
      case 'send-quote':
        await sendQuote();
        break;
      case 'confirm-sent':
        await confirmShared();
        break;
      case 'follow-up':
        await followUp();
        break;
      case 'revise-quote':
        await reviseQuote();
        break;
      case 'create-booking':
        setDialog('booking');
        break;
      case 'mark-booked':
        try {
          await transitionStage({ toStage: 'WON' });
        } catch (e) {
          quotesApi.setLoadError((e as Error).message);
        }
        break;
      case 'record-payment':
        setPayNonce((n) => n + 1);
        agreementAnchor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      case 'confirm-booking':
        setDialog('confirm');
        break;
      case 'manage-wedding':
        if (subject.wedding) router.push(`/admin/weddings/${subject.wedding.id}`);
        break;
      case 'create-wedding':
        setDialog('convert');
        break;
      case 'come-back':
        setDialog('come-back');
        break;
      case 'view-reason':
        setShowReason((v) => !v);
        break;
    }
  };
  const onSecondary = (secondary: SecondaryActionId) => {
    if (secondary === 'revise-quote') return void reviseQuote();
    if (secondary === 'mark-sent') return void markSent();
    if (secondary === 'share-again') return void shareQuote('again', 'open');
    if (secondary === 'not-sent') return void notSent();
    if (secondary === 'view-reason') return setShowReason((v) => !v);
    setDialog(secondary === 'customer-accepted' ? 'accept' : secondary === 'customer-declined' ? 'decline' : 'not-proceeding');
  };

  // ---- dialogs: each resolves to an error message, or null when it worked ---------------------------------------------

  const failure = (fallback: string) => quotesApi.lastError.current ?? fallback;

  const saveAcceptance = async (channel: string, note: string) => {
    if (!current) return 'There is no quote to accept.';
    const done = await quotesApi.act(current.id, '/accept', { channel, note: note.trim() || null }, 'Recorded. This is not a confirmed booking yet — create the booking next.');
    if (!done) return failure('Could not record the acceptance.');
    setDialog(null);
    return null;
  };
  const saveDecline = async (reason: string) => {
    if (!current) return 'There is no quote to decline.';
    const done = await quotesApi.act(current.id, '/reject', { reason });
    if (!done) return failure('Could not record the decline.');
    setDialog(null);
    return null;
  };
  const saveBooking = async (v: { weddingDate: string; guestCount: string; city: string }) => {
    if (!current) return 'There is no accepted quote.';
    const guests = Math.max(0, Math.floor(Number(v.guestCount) || 0));
    const done = await quotesApi.act(
      current.id,
      '/create-booking',
      { weddingDate: v.weddingDate || null, guestCount: guests > 0 ? guests : null, city: v.city || null },
      'Booking created. It is pending until you confirm it.'
    );
    if (!done) return failure('Could not create the booking.');
    setDialog(null);
    return null;
  };
  const saveDetails = async (v: EditDetailsValues) => {
    const body = { name: v.name, quotationName: v.quotationName || null, date: v.date || null, guestCount: v.guestCount || null, lineIds: v.lineIds };
    const res = await fetch(`${basePath}/details`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || !payload.success) return payload.issues?.[0]?.message ?? payload.error ?? 'Could not save the details.';
    await Promise.all([load(), quotesApi.load()]);
    setEditNonce((n) => n + 1);
    const { changed, quotation } = payload.data as { changed: string[]; quotation: { quotationNumber: string; revised: boolean } | null };
    quotesApi.setNotice(
      quotation?.revised
        ? `Saved. ${quotation.quotationNumber} is a new revision with the new details — check it, set its valid-until date and send it.`
        : quotation
          ? `Saved. The draft ${quotation.quotationNumber} has the new details — check its discount and tax before you send it.`
          : changed.length > 0 ? 'Saved. The customer’s page shows the new details.' : 'Nothing changed.'
    );
    setDialog(null);
    return null;
  };
  const saveComeBack = async (date: string) => {
    const res = await fetch(`${basePath}/come-back`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date }) });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || !payload.success) return payload.error ?? 'Could not open the booking again.';
    await Promise.all([load(), quotesApi.load()]);
    setEditNonce((n) => n + 1);
    quotesApi.setNotice('The booking is open again on the new date, with the same quotation, invoice and payments.');
    setDialog(null);
    return null;
  };
  const saveConfirm = async () => {
    if (!current?.booking) return 'There is no booking to confirm.';
    const done = await quotesApi.setBookingStatus(current.id, current.booking.id, 'confirmed', 'Booking confirmed — the event has been set up.');
    if (!done) return failure('Could not confirm the booking. Try again — it is safe to retry.');
    setDialog(null);
    return null;
  };
  const saveNotProceeding = async (key: NotProceedingKey, detail: string) => {
    const chosen = toStageReason(key, detail);
    if ('error' in chosen) return chosen.error;
    // A pending booking is closed first: if closing the lead then failed, nothing is left half-open the other way round.
    const booking = current?.booking;
    let bookingClosed = false;
    if (current && booking && (booking.status === 'NEW' || booking.status === 'CONTACTED')) {
      const closed = await quotesApi.setBookingStatus(current.id, booking.id, 'closed');
      if (!closed) return failure('Could not close the pending booking.');
      bookingClosed = true;
    }
    try {
      await transitionStage({ toStage: 'LOST', reason: chosen.reason, reasonDetail: chosen.reasonDetail });
    } catch (e) {
      return `${bookingClosed ? 'The booking was closed, but the lead could not be: ' : ''}${(e as Error).message}`;
    }
    setDialog(null);
    return null;
  };

  const reasonPanel =
    state === 'NOT_PROCEEDING' && showReason ? (
      <div className="rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-700">
        <b>Reason:</b> {closedReason ?? 'Marked as not proceeding'}
        {acceptedOn && <p className="mt-1 text-gray-500">The customer’s acceptance ({acceptedOn}{acceptedVia ? `, ${acceptedVia}` : ''}) is still shown in the journey and the timeline.</p>}
      </div>
    ) : null;

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 pb-28 sm:p-6 sm:pb-6">
      {subject.archivedAt && (
        <ArchivedNotice sourceType={sourceType} id={id} archivedAt={subject.archivedAt} canRestore={isFounder} onRestored={load} />
      )}
      <LeadWorkspaceHeader
        subject={subject}
        customerName={customerName}
        weddingDate={eventDate ?? weddingDetails.date}
        guestCount={weddingDetails.guestCount}
        city={customer.city}
        chips={{ quotation: quotationChip(current, state), booking: bookingChip(current, state) }}
        onTransition={transitionStage}
        onAssign={assign}
        quotationName={customer.quotationName}
        onEdit={sourceType !== 'LEAD' && !subject.archivedAt && state !== 'NOT_PROCEEDING' ? () => setDialog('edit') : undefined}
        nextAction={
          <div className="grid gap-3">
            {activePending && (
              <div className="hidden md:block">
                <SendConfirmBar prompt={pendingPrompt(activePending)} busy={busy} onYes={confirmPending} onNotYet={notYet} />
              </div>
            )}
            <NextActionCard action={action} busy={busy} onPrimary={onPrimary} onSecondary={onSecondary} reasonPanel={reasonPanel} />
          </div>
        }
      />

      <JourneyStepper steps={steps} />

      {showAgreement && current && (
        <div ref={agreementAnchor} className="scroll-mt-4">
          <AgreementPanel
            key={payNonce}
            quotationId={current.id}
            defaultRecording={payNonce > 0}
            onMoney={setMoney}
            onChanged={() => Promise.all([load(), quotesApi.load()])}
            onConfirm={() => setDialog('confirm')}
            onCreateWedding={() => setDialog('convert')}
          />
        </div>
      )}

      {current?.status === 'ACCEPTED' && !subject.wedding && state !== 'NOT_PROCEEDING' && <PrepareEventBox basePath={basePath} eventType={eventType} />}
      {/* The event exists: the customer's code and message are sent from here, without opening the event first. */}
      {subject.wedding && <CoupleSignInCard apiPath={`/api/weddings/${subject.wedding.id}/couple-login`} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <div ref={quoteAnchor} className="scroll-mt-4 lg:col-start-1 lg:row-start-1">
          <QuotationPanel
            key={editNonce}
            ref={panelRef}
            api={quotesApi}
            current={current}
            state={state}
            sourceType={sourceType}
            sourceId={id}
            readOnly={!!subject.wedding || state === 'NOT_PROCEEDING'}
            customerName={customerName}
            quotationName={customer.quotationName}
            eventDate={eventDate}
            eventType={eventType}
            lineDate={eventDate ? weddingDetails.date : null}
            guestCount={weddingDetails.guestCount}
            weddingNumber={weddingNumber}
            closedReason={closedReason}
            onChanged={load}
            vendorSuggestions={sourceType === 'CONSULTATION' ? workspace.consultationVendorSelections : []}
            prefill={
              sourceType === 'CONSULTATION'
                ? consultationQuotationPrefill(weddingDetails.services, workspace.consultationVendorSelections)
                : workspace.vendorInterest.length > 0
                ? workspace.vendorInterest.map((v) => ({
                    description: v.vendorName || v.vendorCategory,
                    category: v.vendorCategory,
                    vendorId: v.vendorId || undefined,
                  }))
                : weddingDetails.services.map((service) => {
                    const label = serviceLabel(service) ?? service;
                    return { description: label, category: label };
                  })
            }
          />
          {current?.status === 'ACCEPTED' && (
            <InvoicesBox quotationId={current.id} eventDate={eventDate} refreshKey={`${payNonce}/${money?.received ?? ''}/${editNonce}/${current.booking?.id ?? ''}/${current.advanceInvoice?.id ?? ''}`} />
          )}
          <VendorEnquiriesPanel sourceType={sourceType} sourceId={id} refreshKey={vendorLinkKey} readOnly={!!subject.wedding || state === 'NOT_PROCEEDING'} />
          <SendToVenuePanel sourceType={sourceType} sourceId={id} onSent={load} readOnly={!!subject.wedding || state === 'NOT_PROCEEDING'} />
        </div>

        <div className="flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="order-2 lg:order-1">
            <ClientCard customer={customer} details={weddingDetails} sourceType={sourceType} />
          </div>
          <div className="order-1 lg:order-2">
            <WhatsAppCard message={message} customerName={customerName} phone={customer.phone} canOpen={canOpenWhatsApp} busy={busy} onSend={sendJourneyMessage} onCopy={copyMessage} />
          </div>
          <div className="order-3">
            <VendorInterestPanel
              vendorInterest={workspace.vendorInterest}
              sourceType={sourceType}
              consultationId={id}
              services={weddingDetails.services}
              city={customer.city}
              onSelectionChanged={load}
            />
          </div>
        </div>

        <div className="lg:col-start-1 lg:row-start-2 lg:self-start">
          <Timeline
            activities={workspace.timeline}
            onAddNote={addNote}
            lostReasonText={subject.pipelineStage === 'LOST' ? [lost.label, lost.detail].filter(Boolean).join(' — ') : null}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <TaskPanel tasks={workspace.tasks} onAddTask={addTask} onCompleteTask={completeTask} readOnly={!!subject.wedding} />
        <InsightsPanel insights={workspace.insights} />
      </div>

      {/* Phone: the one Next action stays within thumb reach, just above the admin's bottom navigation. */}
      {/* While a "did you press Send?" answer is pending, that question takes this spot — coming back from WhatsApp on a
          phone, it is the first thing within reach. */}
      <div className="fixed inset-x-0 bottom-[54px] z-30 border-t border-gray-200 bg-white px-3.5 py-2.5 shadow-[0_-6px_18px_rgba(17,24,39,0.06)] md:hidden">
        {activePending ? (
          <SendConfirmBar prompt={pendingPrompt(activePending)} busy={busy} onYes={confirmPending} onNotYet={notYet} />
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={onPrimary}
            className={`flex min-h-[52px] w-full items-center justify-center rounded-xl px-5 text-base font-semibold text-white disabled:opacity-50 ${
              action.quiet ? 'bg-gray-900' : 'bg-gradient-to-r from-amber-500 to-rose-500 shadow-md'
            }`}
          >
            {busy ? 'Working…' : action.label}
          </button>
        )}
      </div>

      {/* The founder only (the server refuses everyone else); a lead that became a customer record is refused there too. */}
      {isFounder && !workspace.subject.archivedAt && (
        <section aria-label="Archive this lead" className="rounded-2xl border border-gray-100 bg-white p-5">
          <h2 className="text-sm font-bold text-gray-900">Archive this lead</h2>
          <p className="mb-3 mt-1 text-sm text-gray-600">For a test entry, a wrong number or a duplicate. It leaves the lead lists; nothing is deleted. Its quotations, tasks and history stay, and every link already shared keeps working. A lead that already has a booking, an event, an invoice or a payment cannot be archived.</p>
          <DeleteLead sourceType={sourceType} id={id} onDeleted={() => router.replace('/admin/crm')} />
        </section>
      )}

      {dialog === 'accept' && <AcceptDialog customerName={customerName} onSave={saveAcceptance} onClose={() => setDialog(null)} />}
      {dialog === 'decline' && <DeclineDialog customerName={customerName} onSave={saveDecline} onClose={() => setDialog(null)} />}
      {dialog === 'come-back' && (
        <ComeBackDialog customerName={customerName} today={new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())} onSave={saveComeBack} onClose={() => setDialog(null)} />
      )}
      {dialog === 'edit' && (
        <EditDetailsDialog
          defaults={{
            name: customer.name ?? '',
            quotationName: customer.quotationName ?? '',
            date: weddingDetails.date && /^\d{4}-\d{2}-\d{2}$/.test(weddingDetails.date) ? weddingDetails.date : '',
            guestCount: weddingDetails.guestCount ? String(weddingDetails.guestCount) : '',
          }}
          dateText={weddingDetails.date}
          lines={(current?.items ?? []).map((i) => ({ id: i.id, description: i.description, functionLabel: i.functionLabel, quantity: i.quantity, dated: !!i.eventDate }))}
          sent={!!current && current.status !== 'DRAFT'}
          fixed={current?.status === 'ACCEPTED' || !!current?.booking}
          onSave={saveDetails}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'booking' && (
        <BookingDialog
          onSave={saveBooking}
          onClose={() => setDialog(null)}
          defaults={{
            // Only an exact YYYY-MM-DD is offered; free-text dates are left blank for staff to enter.
            weddingDate: weddingDetails.date && /^\d{4}-\d{2}-\d{2}$/.test(weddingDetails.date) ? weddingDetails.date : '',
            guestCount: weddingDetails.guestCount ? String(weddingDetails.guestCount) : '',
            city: customer.city ?? '',
          }}
        />
      )}
      {dialog === 'confirm' && <ConfirmBookingDialog confirmationAmount={money?.confirmationAmount ?? 0} onSave={saveConfirm} onClose={() => setDialog(null)} />}
      {dialog === 'not-proceeding' && (
        <NotProceedingDialog
          customerName={customerName}
          hasPendingBooking={!!current?.booking && (current.booking.status === 'NEW' || current.booking.status === 'CONTACTED')}
          onSave={saveNotProceeding}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'convert' && (
        <ConvertToWeddingDialog
          defaultCity={customer.city ?? ''}
          onClose={() => setDialog(null)}
          onConvert={async (input) => {
            await convert(input);
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

// An archived lead (6 Dec 2026): nothing was deleted, so it opens as before; only the founder can put it back into the lists.
function ArchivedNotice({ sourceType, id, archivedAt, canRestore, onRestored }: { sourceType: string; id: string; archivedAt: string; canRestore: boolean; onRestored: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function restore() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/crm/leads/${sourceType}/${id}/restore`, { method: 'POST' });
      const b = await res.json().catch(() => ({}));
      if (!res.ok || !b.success) throw new Error(b.error ?? 'That did not work. Please try again.');
      onRestored();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <p>
        <b>Archived</b> on {new Date(archivedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. It is not in the lead lists. Its quotations and history are kept, and every link already shared keeps working.
      </p>
      {canRestore && (
        <button type="button" disabled={busy} onClick={() => void restore()} className="inline-flex min-h-11 items-center rounded-full bg-gray-900 px-4 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? 'Restoring…' : 'Restore to the lead lists'}
        </button>
      )}
      {error && <p role="alert" className="w-full text-red-700">{error}</p>}
    </div>
  );
}
