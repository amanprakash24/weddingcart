import type { BillTo } from '@/lib/invoice/billTo';
import type { PayTo } from '@/lib/invoice/document';
import type { ReceiptIssuer } from '@/components/proposal/PaymentReceipt';
import type { WorkspaceMoney } from './MoneyContext';
// Mirrors services/weddingWorkspace.service.ts's WeddingWorkspace, Date
// fields as ISO strings — same JSON-serialization convention as
// components/crm/workspace/types.ts.
import type { WorkspaceActivity, WorkspaceTask, WorkspaceInsight } from '@/components/crm/workspace/types';
import type { AgreementMoneyView } from '@/lib/commercial/view';

export type WeddingStatus = 'PLANNING' | 'ACTIVE' | 'POSTPONED' | 'COMPLETED' | 'CANCELLED';
export type VendorBookingStatus =
  | 'PENDING_VENDOR_CONFIRMATION'
  | 'CONFIRMED'
  | 'DECLINED'
  | 'CUSTOMER_APPROVAL_PENDING'
  | 'CANCELLED'
  | 'COMPLETED';
export type MilestoneStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'BLOCKED';
export type WeddingHealth = 'HEALTHY' | 'AT_RISK' | 'OVERDUE';
export type InvoiceStatus = 'DRAFT' | 'SENT' | 'PARTIALLY_PAID' | 'PAID';
export type InvoiceKind = 'ADVANCE' | 'BALANCE' | 'OTHER' | 'ADDITIONAL';
export type ManualPaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
export type PaymentStatus = 'SUCCESS' | 'FAILED' | 'REFUNDED' | 'REVERSED';
export type PaymentLinkStatus = 'CREATED' | 'PAID' | 'EXPIRED' | 'CANCELLED';
export type PayoutStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED';

export interface WorkspacePayout {
  id: string;
  grossAmount: number;
  commissionRate: number;
  commissionAmount: number;
  netAmount: number;
  status: PayoutStatus;
  paidAt: string | null;
}

export interface WorkspaceVendorBooking {
  id: string;
  vendorId: string | null; // null = arranged by Shaadi Shopping itself (PR A correction)
  provider: 'VENDOR' | 'SHAADI_SHOPPING';
  vendorName: string;
  vendorCategory: string;
  // What the service is, from its quotation line (PR A, 26 Nov 2026); null on older services.
  description: string | null;
  serviceCategory: string | null;
  serviceDate: string | null;
  quotedPrice: number | null; // hidden (null) without vendor-money access
  discountShare: number | null;
  status: VendorBookingStatus;
  agreedPrice: number;
  workOrderNumber: string | null; // an issued work order fixes the price (26 Nov 2026)
  declineReason: string | null;
  respondedAt: string | null;
  onTimeService: boolean | null;
  payout: WorkspacePayout | null;
}

export interface VendorSearchResult {
  id: string;
  name: string;
  city: string;
  category: string;
}

export interface WorkspaceWeddingEvent {
  id: string;
  type: string;
  label: string | null;
  date: string;
  startTime: string | null;
  venueName: string | null;
  venueAddress: string | null;
  city: string;
  budget: number | null;
  tasks: { id: string; title: string; status: string; dueAt: string | null }[];
  vendorBookings: WorkspaceVendorBooking[];
  // Couple-controlled functions (22 Nov 2026)
  endTime?: string | null;
  description?: string | null;
  atBookedVenue?: boolean;
  addedByCouple?: boolean;
  confirmation?: 'CONFIRMED' | 'WAITING' | 'NOT_POSSIBLE';
  confirmationNote?: string | null;
  pendingChange?: import('@/lib/wedding/coupleFunctions').PendingFunctionChange | null;
  updatedAt?: string;
}

export interface WorkspaceMilestone {
  id: string;
  label: string;
  sortOrder: number;
  status: MilestoneStatus;
  dueDate: string | null;
}

export interface WorkspaceDocument {
  id: string;
  category: string;
  visibility: 'INTERNAL' | 'CUSTOMER_VISIBLE';
  fileName: string;
  url: string;
  createdAt: string;
}

export interface WorkspaceInvoiceItem {
  id: string;
  description: string;
  vendorName: string | null;
  amount: number;
  quantity: number;
}

export interface WorkspacePayment {
  id: string;
  amount: number;
  method: string;
  status: PaymentStatus;
  paidAt: string;
  razorpayPaymentId: string | null;
  reference?: string | null;
  recordedByName?: string | null;
  receiptId?: string | null;
  reversalReason?: string | null; // set when the payment was recorded by mistake and reversed
  reversedAt?: string | null;
  reversedByName?: string | null;
}

export interface WorkspacePaymentLink {
  id: string;
  shortUrl: string;
  status: PaymentLinkStatus;
  expiresAt: string | null;
  createdAt: string;
}

export interface WorkspaceInvoice {
  id: string;
  invoiceNumber: string;
  clientName: string;
  status: InvoiceStatus;
  subtotal: number;
  discount: number;
  gstEnabled: boolean;
  gstAmount: number;
  total: number;
  amountPaid: number;
  outstanding: number;
  // PR 7: credit notes and the cancelled state
  creditedAmount: number;
  refundOwed: number;
  creditNotes: { id: string; number: string; amount: number; gstAmount: number; reason: string; issuedAt: string }[];
  voidedAt: string | null; // from its cancellation record (PR #288)
  voidReason: string | null;
  cancellationNumber: string | null;
  createdAt: string;
  kind: InvoiceKind;
  changeRequestId: string | null;
  quotationId: string | null;
  bookingId: string | null;
  issuedAt: string | null;
  sellerGstin: string | null;
  // 16 Dec 2026: who it is billed to (lib/invoice/billTo.ts) and whether that can still be corrected
  billTo: BillTo & { source: 'INVOICE' | 'WEDDING' | 'ORIGINAL' };
  billToCorrectable: boolean;
  confirmationId: string | null;
  confirmationLines: { description: string; functionLabel: string | null; quantity: number; unitPrice: number }[] | null;
  confirmationTotals: { number: string; subtotal: number; discount: number; gst: number; total: number } | null;
  items: WorkspaceInvoiceItem[];
  payments: WorkspacePayment[];
  paymentLinks: WorkspacePaymentLink[];
}

export interface WorkspaceFinance {
  budget: { planned: number | null; committed: number; variance: number | null };
  invoices: WorkspaceInvoice[];
  totals: { invoicedTotal: number; collected: number; outstanding: number; credited: number; refundOwed: number };
  // 16 Dec 2026: who the invoices are billed to now, every billing record, and the printed invoice's letterhead + UPI
  billTo: {
    current: BillTo | null;
    history: { id: string; invoiceNumber: string | null; name: string; phone: string | null; email: string | null; address: string | null; gstin: string | null; reason: string | null; createdAt: string; createdByName: string | null }[];
  };
  issuer: ReceiptIssuer;
  payTo: PayTo | null;
  // The accepted quotation the wedding was booked on — what was agreed. Null when the wedding did not come from one.
  agreement: {
    quotationId: string;
    quotationNumber: string;
    revision: number;
    bookingId: string | null;
    acceptedAt: string | null;
    customerName?: string | null;
    subtotal: number;
    discount: number;
    gstEnabled: boolean;
    gstAmount: number;
    total: number;
    advance: number;
    balance: number;
    terms: string | null;
    lines: { description: string; category: string | null; quantity: number; unitPrice: number; functionLabel?: string | null }[];
    hasBalanceInvoice: boolean;
    // Money v1: the frozen 25% rule and what has been received against it; null for a wedding whose agreement predates the rule.
    money?: AgreementMoneyView | null;
  } | null;
}

// A wedding task also says which function / vendor booking it belongs to (both are on the row the server sends).
export type WeddingTask = WorkspaceTask & { weddingEventId?: string | null; vendorBookingId?: string | null };

export interface WeddingWorkspace {
  wedding: {
    id: string;
    weddingNumber: string;
    status: WeddingStatus;
    source: 'CRM' | 'BOOKING';
    primaryDate: string;
    city: string;
    guestCount: number | null;
    weddingType: string | null;
    totalBudget: number | null;
    coordinatorId?: string | null;
    coordinatorName: string | null;
    customerName: string | null;
    enquiredByName?: string | null; // who enquired: the customer's name, else the name on the enquiry it came from
    customerPhone?: string | null; // the enquiry person's mobile (Wedding.customerPhone)
    createdAt: string;
    completedAt: string | null;
  };
  // The lead / enquiry / consultation this wedding came from (for a link back), or null.
  sourceLead: { sourceType: 'LEAD' | 'ENQUIRY' | 'CONSULTATION'; id: string } | null;
  health: WeddingHealth;
  couple: {
    brideName: string | null;
    bridePhone: string | null;
    groomName: string | null;
    groomPhone: string | null;
    preferredLanguage: string | null;
    preferences: string | null;
  } | null;
  events: WorkspaceWeddingEvent[];
  servicesWithoutFunction: WorkspaceVendorBooking[]; // services not part of any function (PR A correction)
  timeline: WorkspaceMilestone[];
  activity: WorkspaceActivity[];
  tasks: WeddingTask[];
  documents: WorkspaceDocument[];
  finance: WorkspaceFinance;
  // What of the money this person may see (lib/wedding/moneyView.ts). Absent from older responses = everything.
  money?: WorkspaceMoney;
  guests: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    category: string | null;
    accompanyingGuests: number;
    childrenCount: number;
    rsvpStatus: string;
    rsvpToken: string;
    invitedAt?: string | Date | null;
    functionResponses: { status: string; weddingEvent: { id: string; type: string; label: string | null } }[];
  }[];
  insights: WorkspaceInsight[];
}
