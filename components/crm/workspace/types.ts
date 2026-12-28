// Mirrors services/leadWorkspace.service.ts's LeadWorkspace, with Date
// fields as ISO strings (JSON serialization), same convention as
// components/crm/types.ts's LeadInboxItem vs. the service's Date fields.
import type { PipelineStage, SourceType } from '@/components/crm/types';
import type { LostReason } from '@/lib/crm/pipeline';
import type { SourceView } from '@/lib/attribution/view';

export interface WorkspaceActivity {
  id: string;
  type: string;
  summary: string;
  detail: string | null;
  aiGenerated: boolean;
  performedByName: string | null;
  createdAt: string;
}

export interface WorkspaceTask {
  id: string;
  title: string;
  description: string | null;
  status: 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  dueAt: string | null;
  completedAt: string | null;
  assignedToName: string | null;
  createdAt: string;
}

export interface WorkspaceInsight {
  id: string;
  generatedBy: 'AI' | 'HUMAN';
  source: string | null;
  summary: string;
  nextAction: string | null;
  sentiment: string | null;
  confidence: number | null;
  createdAt: string;
}

export interface LeadWorkspace {
  subject: {
    sourceType: SourceType;
    id: string;
    pipelineStage: PipelineStage;
    assignedTo: { id: string; name: string | null } | null;
    assignedBy: { id: string; name: string | null } | null;
    assignedAt: string | null;
    lostReason: LostReason | null;
    lostReasonDetail: string | null;
    holdReason: string | null;
    createdAt: string;
    archivedAt: string | null;
    wedding: { id: string; weddingNumber: string } | null;
    hasAcceptedQuotation: boolean;
  };
  source: SourceView; // where the website visit came from (Phase 1a); both null = Unrecorded
  customer: { name: string | null; phone: string; email: string | null; city: string | null };
  weddingDetails: {
    date: string | null;
    type: string | null;
    guestCount: number | null;
    budget: number | null;
    budgetRange: string | null;
    venueType: string | null;
    services: string[];
  };
  vendorInterest: { vendorId: string; vendorName: string; vendorCategory: string }[];
  consultationVendorSelections: { serviceKey: string; vendorId: string; vendorName: string; vendorCity: string; vendorCategory: string }[];
  timeline: WorkspaceActivity[];
  tasks: WorkspaceTask[];
  insights: WorkspaceInsight[];
}

// Mirrors services/quotation.service.ts's QuotationView, with Dates as ISO strings.
export interface WorkspaceQuotation {
  id: string;
  businessId?: string; // whose quotation; Shaadi Shopping's carry the included planning & coordination row
  quotationNumber: string;
  revision: number;
  status: 'DRAFT' | 'READY_TO_SHARE' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'SUPERSEDED';
  subtotal: number;
  discount: number;
  gstEnabled: boolean;
  gstAmount: number;
  total: number;
  advanceAmount: number;
  balance: number;
  validUntil: string | null;
  terms: string | null;
  inclusions: string | null;
  exclusions: string | null;
  notes: string | null;
  // Proposal link (08-quotation.md §15). Only whether a link exists — the link itself is shown once, when created.
  hasCustomerLink: boolean;
  linkOnEarlierVersion?: boolean; // the couple's link was made for an earlier version and now shows this one (22 Nov 2026)
  customerTokenCreatedAt: string | null;
  customerViewedAt: string | null;
  changesRequestedAt: string | null;
  changesRequestNote: string | null;
  // The Booking created from this quotation, if any.
  booking: { id: string; status: 'NEW' | 'CONTACTED' | 'CONFIRMED' | 'CLOSED' } | null;
  // Created automatically when the booking/lead converted to a wedding (draft; no tax in V1).
  advanceInvoice: { id: string; invoiceNumber: string; status: 'DRAFT' | 'SENT' | 'PARTIALLY_PAID' | 'PAID' } | null;
  sentAt: string | null;
  acceptedAt: string | null;
  acceptedChannel: string | null;
  acceptedNote: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  items: {
    id: string;
    sortOrder: number;
    description: string;
    category: string | null;
    functionLabel: string | null;
    customFunction?: boolean; // D6: functionLabel is a custom-named function
    eventDate: string | null; // ISO; the day this line happens (PR A)
    arrangedBySs?: boolean; // Shaadi Shopping arranges it itself (PR A correction)
    vendorId: string | null;
    vendor: { id: string; name: string; city: string; category: string } | null;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }[];
}
