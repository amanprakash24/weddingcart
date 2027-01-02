// Record ownership (docs/wedding-os/15-record-ownership.md, approved 4 Oct 2026). Pure.
//
// The records that carry their owner directly (§4.3). Everything else (lines, events, guests, tasks, activity …) is reached only
// through one of these, so it inherits the owner. Phase B scopes every query on these tables by the logged-in business, and a CI
// scan fails on an unscoped one.

// The platform business — Shaadi Shopping itself. Created by migration 20261004120000_add_business_ownership; every record that
// existed before ownership belongs to it.
export const PLATFORM_BUSINESS_ID = 'shaadi-shopping';

export const OWNED_MODELS = [
  'Lead',
  'Enquiry',
  'Consultation',
  'Quotation',
  'Booking',
  'CommercialAgreement',
  'Confirmation', // PR 8: services confirmed together
  'Wedding',
  'Invoice',
  'Payment',
  // A venue's client (11 Nov 2026): one per mobile per business — its enquiries hang from it.
  'BusinessClient',
  // Venue OS money-out (13 Dec 2026): the business's own suppliers and the money it spends.
  'Supplier',
  'Expense',
  'SupplierBill',
  'BillPayment',
  'CostEstimateLine',
  'FoodMenuCard', // a venue's saved menu card (2 Jan 2027)
  'InvoiceBillTo', // who a wedding's invoices are billed to (16 Dec 2026)
] as const;

export type OwnedModel = (typeof OWNED_MODELS)[number];

// Records that belong to their business THROUGH a parent (§4.3, Phase B2): visible only when a parent chain leads to the current
// business; never created or re-pointed under another business's record.
export const CHILD_MODELS = [
  'ConsultationVendorSelection', 'BookingItem', 'InvoiceItem', 'QuotationItem', 'LeadInsight', 'Couple', 'WeddingEvent', 'Guest',
  'GuestFunctionResponse', 'VendorEnquiry', 'VendorBooking', 'TimelineMilestone', 'Document', 'Task', 'ActivityLog', 'ApprovalRequest',
  'PaymentLink', 'Payout', 'PaymentSubmission', 'PaymentInstalment', 'CoupleVendor', 'VendorQuoteRequest', 'VendorQuoteFunction', 'WeddingMember', 'CoupleChecklistItem', 'FoodMenu', 'CoupleBudgetCategory', 'CoupleExpense', 'VendorPayment', 'VendorWorkOrder', 'VendorInvoice', 'WorkOrderAdjustment', 'CreditNote', 'ConfirmationLine', 'VendorQuoteLine',
  'InvoiceCancellation', 'ChangeRequest', 'ChangeRequestApproval', // invoice lifecycle (6 Dec 2026)
  'EventPreparation', // what is ready for a lead's event before it exists (30 Dec 2026)
  'QuotationEarlierLink', // a shared quotation link kept when another is made (6 Dec 2026)
] as const;

export type ChildModel = (typeof CHILD_MODELS)[number];
export interface ParentLink {
  relation: string; // the relation field
  fk: string; // its foreign-key column
  model: OwnedModel | ChildModel;
}

const link = (relation: string, model: OwnedModel | ChildModel, fk = `${relation}Id`): ParentLink => ({ relation, fk, model });

// Every relation from an owned or child record to another owned or child record — kept equal to the schema by
// lib/ownership/guard.test.ts. Reading a child follows these links to its business; writing any record checks each linked id.
export const PARENT_LINKS: Record<OwnedModel | ChildModel, ParentLink[]> = {
  Lead: [],
  Consultation: [link('client', 'BusinessClient')],
  BusinessClient: [],
  Supplier: [],
  FoodMenuCard: [],
  Expense: [link('supplier', 'Supplier'), link('wedding', 'Wedding')], // its supplier and its booking, both of the same business
  SupplierBill: [link('supplier', 'Supplier'), link('wedding', 'Wedding')],
  BillPayment: [link('bill', 'SupplierBill')],
  CostEstimateLine: [link('wedding', 'Wedding')],
  InvoiceBillTo: [link('wedding', 'Wedding'), link('invoice', 'Invoice')],
  Enquiry: [link('consultation', 'Consultation')],
  Quotation: [link('lead', 'Lead'), link('enquiry', 'Enquiry'), link('consultation', 'Consultation'), link('advanceInvoice', 'Invoice')],
  Booking: [link('enquiry', 'Enquiry'), link('consultation', 'Consultation'), link('quotation', 'Quotation')],
  CommercialAgreement: [link('quotation', 'Quotation'), link('booking', 'Booking'), link('confirmation', 'Confirmation')],
  Confirmation: [link('quotation', 'Quotation')],
  Wedding: [link('sourceLead', 'Lead'), link('sourceEnquiry', 'Enquiry'), link('sourceConsultation', 'Consultation'), link('sourceBooking', 'Booking')],
  Invoice: [link('wedding', 'Wedding'), link('quotation', 'Quotation'), link('booking', 'Booking'), link('confirmation', 'Confirmation'), link('changeRequest', 'ChangeRequest')],
  Payment: [link('invoice', 'Invoice')],
  ConsultationVendorSelection: [link('consultation', 'Consultation')],
  BookingItem: [link('booking', 'Booking')],
  InvoiceItem: [link('invoice', 'Invoice')],
  QuotationItem: [link('quotation', 'Quotation')],
  LeadInsight: [link('lead', 'Lead'), link('enquiry', 'Enquiry'), link('consultation', 'Consultation')],
  Couple: [link('wedding', 'Wedding')],
  WeddingEvent: [link('wedding', 'Wedding')],
  Guest: [link('wedding', 'Wedding')],
  GuestFunctionResponse: [link('guest', 'Guest'), link('weddingEvent', 'WeddingEvent')],
  VendorEnquiry: [link('lead', 'Lead'), link('enquiry', 'Enquiry'), link('consultation', 'Consultation'), link('quotation', 'Quotation'), link('wedding', 'Wedding')],
  VendorBooking: [link('wedding', 'Wedding'), link('weddingEvent', 'WeddingEvent')], // its wedding always; its function only when it has one (PR A correction)
  TimelineMilestone: [link('wedding', 'Wedding')],
  Document: [link('wedding', 'Wedding'), link('vendorBooking', 'VendorBooking')],
  Task: [link('lead', 'Lead'), link('enquiry', 'Enquiry'), link('consultation', 'Consultation'), link('wedding', 'Wedding'), link('weddingEvent', 'WeddingEvent'), link('vendorBooking', 'VendorBooking')],
  ActivityLog: [link('lead', 'Lead'), link('enquiry', 'Enquiry'), link('consultation', 'Consultation'), link('wedding', 'Wedding'), link('vendorBooking', 'VendorBooking')],
  ApprovalRequest: [link('wedding', 'Wedding'), link('weddingEvent', 'WeddingEvent')],
  PaymentLink: [link('invoice', 'Invoice')],
  Payout: [link('vendorBooking', 'VendorBooking')],
  VendorPayment: [link('vendorBooking', 'VendorBooking')],
  VendorWorkOrder: [link('vendorBooking', 'VendorBooking')],
  VendorInvoice: [link('vendorBooking', 'VendorBooking'), link('workOrder', 'VendorWorkOrder')], // the vendor's invoice for one job (22 Dec 2026)
  WorkOrderAdjustment: [link('workOrder', 'VendorWorkOrder')],
  CreditNote: [link('invoice', 'Invoice')],
  ConfirmationLine: [link('confirmation', 'Confirmation')],
  VendorQuoteLine: [link('enquiry', 'VendorEnquiry'), link('quotationItem', 'QuotationItem'), link('vendorBooking', 'VendorBooking')], // a vendor quotation's line (PR B)
  // The couple's "I have paid" claims (Roadmap 1.3) belong to the business whose quotation they are on.
  PaymentSubmission: [link('quotation', 'Quotation')],
  CoupleVendor: [link('wedding', 'Wedding'), link('weddingEvent', 'WeddingEvent')],
  VendorQuoteRequest: [link('wedding', 'Wedding'), link('weddingEvent', 'WeddingEvent')],
  VendorQuoteFunction: [link('request', 'VendorQuoteRequest'), link('weddingEvent', 'WeddingEvent')],
  PaymentInstalment: [link('agreement', 'CommercialAgreement')],
  WeddingMember: [link('wedding', 'Wedding')],
  CoupleChecklistItem: [link('wedding', 'Wedding'), link('weddingEvent', 'WeddingEvent')],
  FoodMenu: [link('wedding', 'Wedding'), link('weddingEvent', 'WeddingEvent')],
  CoupleBudgetCategory: [link('wedding', 'Wedding')],
  CoupleExpense: [link('wedding', 'Wedding')],
  InvoiceCancellation: [link('invoice', 'Invoice')],
  ChangeRequest: [link('wedding', 'Wedding'), link('quotation', 'Quotation'), link('weddingEvent', 'WeddingEvent')],
  ChangeRequestApproval: [link('changeRequest', 'ChangeRequest')],
  QuotationEarlierLink: [link('quotation', 'Quotation')],
  EventPreparation: [link('lead', 'Lead'), link('enquiry', 'Enquiry'), link('consultation', 'Consultation')],
};

// Links from a record to another record of the SAME model (a quotation revision, a milestone dependency). Checked on writes like
// any parent, but never followed when reading (a record's business comes from its other links).
export const SELF_LINKS: Partial<Record<OwnedModel | ChildModel, ParentLink[]>> = {
  Quotation: [link('supersedes', 'Quotation')],
  TimelineMilestone: [link('dependsOn', 'TimelineMilestone')],
  Guest: [link('pairedGuest', 'Guest')], // "comes with": the partner must be on the same wedding (services/guest.service.ts setPartner)
};

// Every relation field (either direction) from an owned / child record to an OWNED record — kept equal to the schema by
// lib/ownership/children.test.ts. Nested writes through these are limited (lib/ownership/guard.ts: nestedOwnedWrite): only
// `connect` / `disconnect` on a forward link (a PARENT_LINKS / SELF_LINKS relation, whose id is then checked); never a nested
// create of an owned record, and nothing through a back-relation (which could pull another business's record onto this one).
export const OWNED_RELATIONS: Partial<Record<OwnedModel | ChildModel, string[]>> = {
  Lead: ['quotations', 'wedding'],
  Enquiry: ['quotations', 'wedding', 'bookings', 'consultation'],
  Consultation: ['quotations', 'wedding', 'bookings', 'enquiries', 'client'],
  BusinessClient: ['consultations'],
  Quotation: ['supersedes', 'supersededBy', 'lead', 'enquiry', 'consultation', 'advanceInvoice', 'invoices', 'booking', 'agreements', 'confirmations'],
  Booking: ['enquiry', 'consultation', 'invoices', 'wedding', 'agreement', 'quotation'],
  CommercialAgreement: ['quotation', 'booking', 'confirmation'],
  Confirmation: ['quotation', 'agreement', 'invoices'],
  Wedding: ['sourceLead', 'sourceEnquiry', 'sourceConsultation', 'sourceBooking', 'invoices', 'businessExpenses', 'supplierBills', 'costEstimates', 'invoiceBillTo'],
  Supplier: ['expenses', 'bills'],
  Expense: ['supplier', 'wedding'],
  SupplierBill: ['supplier', 'wedding', 'payments'],
  BillPayment: ['bill'],
  CostEstimateLine: ['wedding'],
  InvoiceBillTo: ['wedding', 'invoice'],
  Invoice: ['wedding', 'payments', 'quotation', 'booking', 'advanceForQuotation', 'confirmation', 'billTo'],
  Payment: ['invoice'],
  ConsultationVendorSelection: ['consultation'],
  BookingItem: ['booking'],
  InvoiceItem: ['invoice'],
  QuotationItem: ['quotation'],
  LeadInsight: ['lead', 'enquiry', 'consultation'],
  Couple: ['wedding'],
  WeddingEvent: ['wedding'],
  VendorBooking: ['wedding'], // PR A correction: a service belongs to its wedding
  Guest: ['wedding'],
  VendorEnquiry: ['lead', 'enquiry', 'consultation', 'quotation', 'wedding'],
  TimelineMilestone: ['wedding'],
  Document: ['wedding'],
  Task: ['lead', 'enquiry', 'consultation', 'wedding'],
  ActivityLog: ['lead', 'enquiry', 'consultation', 'wedding'],
  ApprovalRequest: ['wedding'],
  PaymentLink: ['invoice'],
  CreditNote: ['invoice'],
  InvoiceCancellation: ['invoice'],
  QuotationEarlierLink: ['quotation'],
  EventPreparation: ['lead', 'enquiry', 'consultation'],
  ChangeRequest: ['wedding', 'quotation', 'invoice'],
  ConfirmationLine: ['confirmation'],
  PaymentSubmission: ['quotation'],
  CoupleVendor: ['wedding'],
  VendorQuoteRequest: ['wedding'],
  PaymentInstalment: ['agreement'],
  WeddingMember: ['wedding'],
  CoupleChecklistItem: ['wedding'],
  FoodMenu: ['wedding'],
  CoupleBudgetCategory: ['wedding'],
  CoupleExpense: ['wedding'],
};
