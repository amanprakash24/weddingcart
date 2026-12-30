# 08 — Quotation (functional design)

**Status: BUILT through S4 (20 Sep 2026); S5 pending.** Slices S1–S4 are open as stacked PRs **#105 → #106 → #107 →
#108** (see §13). This document was the design; it now also records what was built and where the build differs from
the original plan (§14). Nothing here has reached `main` or production yet — the production database still needs
S1's migration first (§13).

Closes P0-1 in `docs/VIVAH_OS_TECH_COMPLETION.md` (Enquiry → Quotation → Approval → Booking) and implements the
founding-team decisions of 20 Sep 2026: **Lead / Consultation / Enquiry stay parallel tables**, **several Enquiries per
Consultation**, **payment comes after the wedding**, and **an accepted quotation's advance becomes an Invoice
automatically** (payment link stays manual).

Principle (handoff §2): reuse what exists, put business rules on the server, no manual database repair.

---

## 1. Scope

**V1 (built):** a quotation with line items, server-side totals, discount, an optional typed tax amount, an advance
amount, a validity date; send, revise, accept, reject, expire; create a Booking from an accepted quotation; on
conversion to a Wedding, automatically create the advance Invoice; activity trail; staff UI in the CRM workspace.

**Not in V1:** PDF generation, e-signature, customer-portal quote view, multiple parallel options, automatic tax
percentages, quote templates, WhatsApp/email sending (staff copy a prepared message), AI drafting (`07-ai-assistant.md`),
cancelling an accepted quotation.

## 2. What existed before the build (verified) and what was reused

| Existing | Where | How it was used |
|---|---|---|
| `Quotation` model: source FKs, `amount`, `validUntil`, `status`, `pdfUrl`, `createdById` | `prisma/schema.prisma` | Extended. **0 rows in staging and production**, so reshaping needed no data migration (the migration aborts loudly if that ever stops being true). |
| `QuotationStatus` = `DRAFT SENT ACCEPTED REJECTED EXPIRED` | schema | `SUPERSEDED` added. |
| **No** service / repository / route / UI | grep of app, services, repositories, components | All new, following `route → service → repository` (`docs/architecture/repository-contract.md`). |
| Invoice creation: server-computed `total = subtotal − discount + gstAmount`; GST is a **typed amount**, never an auto-percentage (`06-finance.md` §5) | `weddingWorkspace.createInvoice` | Quotation uses the **same money convention**; the advance Invoice reuses `invoiceRepository.create`. |
| Conversion: `convertBookingToWedding` and `convertLeadToWedding`, one transaction behind an advisory lock, idempotent | `services/weddingConversion.service.ts` | The hook point for the automatic advance invoice (one shared helper called from both). |
| `Booking` (`enquiryId`, `consultationId`, `items[]`), admin "Create Booking from Enquiry" | schema, PRs #91/#94 | Booking gained `quotationId`; items are copied from the quote. |
| `ActivityLog` with lead/enquiry/consultation/wedding FKs | schema | Quote events log on the source entity, then on the wedding. |
| CRM pipeline state machine | `lib/crm/pipeline.ts` | Extended with one guarded, server-verified exception (§6.5). |
| `ApprovalRequest` with `subjectType = QUOTATION` | schema | **Not reusable.** `approval.service.create/decideForClient` require a Wedding, which does not exist at quote stage. Acceptance is recorded on the Quotation itself. |

## 3. Domain rules

**Ownership.** A quotation belongs to exactly one source: an Enquiry (per-vendor), a Consultation (multi-service brief)
or a Lead. The database enforces it with a `CHECK` (exactly one FK not null). The source FKs are **`ON DELETE RESTRICT`**,
and the Lead/Enquiry/Consultation delete guards refuse — with a clear message — when quotations exist (quotations are a
commercial record).

**Statuses and transitions**

| From | To | Trigger | Notes |
|---|---|---|---|
| — | `DRAFT` | create | editable; needs ≥ 1 line; blocked if the source already has an open or accepted quotation, or has converted to a Wedding |
| `DRAFT` | `SENT` | send | needs ≥ 1 line and a **future** `validUntil`; stored totals are re-checked against the lines; `sentAt` set |
| `SENT` | `ACCEPTED` | accept | only while inside `validUntil`; staff record channel + note, who and when |
| `SENT` | `REJECTED` | reject | reason required |
| `SENT` | `EXPIRED` | time | applied lazily whenever quotations are read or acted on (no scheduler in V1); frees the source's open slot |
| `SENT` | `SUPERSEDED` | **revise** | at the moment the revision draft is created (see below) |
| `SENT` / `REJECTED` / `EXPIRED` | new `DRAFT` | revise | copies the lines; `revision + 1`; new quotation number; fresh `validUntil` required before sending |
| `ACCEPTED`, `REJECTED`, `EXPIRED`, `SUPERSEDED` | — | terminal | immutable |

- **A `SENT` quote is never edited.** "Revise" copies it into a new `DRAFT` (`revision + 1`, `supersedesId` → old). Only one
  quotation per source may be open (`DRAFT` or `SENT`), so a `SENT` original is marked `SUPERSEDED` **when the revision
  draft is created**, not when it is later sent. **Discarding the revision draft restores the original** (sent again if its
  `validUntil` is still ahead, otherwise expired), so abandoning a revision never leaves the customer without a current
  quotation. A quote can be revised once; a `REJECTED`/`EXPIRED` original keeps its status as history.
- **At most one open (`DRAFT` or `SENT`) quotation per source, and at most one `ACCEPTED`** — enforced by partial unique
  indexes in the database, plus advisory locks on the source and the quotation for every mutation.
- Once a source has an `ACCEPTED` quotation it cannot be revised or rejected and no further quotation can be created for it.
  Cancelling an accepted quote is a booking-cancellation question and is out of V1.
- Only a `DRAFT` can be deleted; anything that was sent is kept as history. Deleting a revision draft restores its predecessor.

## 4. Data model (as built — migration `20260920130000_add_quotation_workflow`)

```prisma
enum QuotationStatus { DRAFT SENT ACCEPTED REJECTED EXPIRED SUPERSEDED }

model Quotation {
  id              String     @id @default(uuid())
  quotationNumber String     @unique                  // QTN-YYYYMM-NNNN
  revision        Int        @default(1)
  supersedesId    String?    @unique                  // the revision this one replaces
  supersedes      Quotation? @relation("QuotationRevision", ...)
  supersededBy    Quotation? @relation("QuotationRevision")

  leadId / enquiryId / consultationId                 // exactly one (DB CHECK); FKs ON DELETE RESTRICT
  status          QuotationStatus @default(DRAFT)

  subtotal        Int                                 // Σ unitPrice × quantity   (server-computed)
  discount        Int             @default(0)
  gstEnabled      Boolean         @default(false)     // NOT defaulted on — see §5
  gstAmount       Int             @default(0)         // typed by staff, like Invoice
  total           Int                                 // subtotal − discount + gstAmount
  advanceAmount   Int             @default(0)         // 0 ≤ advance ≤ total
  validUntil      DateTime?
  terms           String?                             // shown to the customer
  notes           String?                             // internal, never shown
  pdfUrl          String?                             // reserved; no PDF in V1

  sentAt DateTime?
  acceptedAt DateTime?  acceptedById String? (→ User)  acceptedChannel String?  acceptedNote String?
  rejectedAt DateTime?  rejectionReason String?

  advanceInvoiceId String?  @unique                   // idempotency anchor for the automatic invoice
  advanceInvoice   Invoice?                           // Invoice.advanceForQuotation is the back-relation
  booking          Booking?                           // Booking.quotationId is @unique
  items            QuotationItem[]
  createdById String? (→ User)
  createdAt DateTime  updatedAt DateTime

  @@index([leadId]) @@index([enquiryId]) @@index([consultationId]) @@index([status, validUntil])
}

model QuotationItem {
  id; quotationId (CASCADE); sortOrder Int
  description String            // e.g. "Grand Ballroom — 500 guests"
  category String?              // Venue / Catering / Decoration …
  functionLabel String?         // "Sangeet" — informational until a Wedding exists
  vendorId String? (→ Vendor)   // null = custom line; a vendor is assigned after conversion
  unitPrice Int   quantity Int @default(1)
  @@index([quotationId]) @@index([vendorId])
}

// Booking:  quotationId String? @unique  (one Booking per quotation)
// ActivityType: + QUOTATION_SENT, QUOTATION_ACCEPTED, QUOTATION_REJECTED, QUOTATION_REVISED, INVOICE_CREATED
```

**Database guarantees Prisma cannot express, added by hand in the migration:**
- `CHECK` exactly one of `leadId` / `enquiryId` / `consultationId` is set;
- partial unique index — one **open** (`DRAFT`/`SENT`) quotation per source;
- partial unique index — one **`ACCEPTED`** quotation per source;
- money identity `CHECK`: `total = subtotal − discount + gstAmount`, `discount ≤ subtotal`, `advanceAmount ≤ total`, none negative;
- item `CHECK`: `unitPrice ≥ 0`, `quantity ≥ 1`;
- a guard that aborts the migration if `quotations` is not empty (the new NOT NULL columns have no defaults).

The migration is tracked and was applied to **staging**; it has **not** been applied to production.

## 5. Money rules (server-side only)

All amounts are **integer rupees**, like `Invoice`. The API accepts *inputs* (items, discount, GST amount, advance,
dates) and **never accepts totals** — an unknown `total` key is stripped by the schema; totals are recomputed on every
write by `lib/quotation/totals.ts`, and the database's money `CHECK` backs the same identity up.

```
lineTotal = unitPrice × quantity                      (unitPrice ≥ 0, quantity ≥ 1)
subtotal  = Σ lineTotal
0 ≤ discount ≤ subtotal
total     = subtotal − discount + gstAmount            (gstAmount ≥ 0, typed; gstEnabled just labels it)
0 ≤ advanceAmount ≤ total ;  balance = total − advanceAmount   (balance is derived, not stored)
```

Money columns are 32-bit Postgres `INTEGER`, so the totals function refuses anything that could overflow: total ≤ ₹200 crore
(2,000,000,000), unit price ≤ ₹10 crore, quantity ≤ 100,000, at most 50 lines. Violations are `ValidationError` (HTTP 400)
with a message that names the offending line. A tax amount can only be entered when tax is switched on. **No tax
percentage is calculated** — same restraint as `06-finance.md` §5: GST treatment is a compliance question for the CA.

## 6. Flows

### 6.1 Create / edit (DRAFT)
Staff opens the lead/enquiry/consultation in the CRM workspace → **Create quote** → editor: lines, discount, optional tax
amount, advance (₹, with 25/30/50 % shortcuts that fill the ₹ amount), valid until, terms, internal note. Enquiry-sourced
quotes pre-fill the vendor line; consultation-sourced quotes start from its service list. A live totals preview is shown
while typing — **only a preview**; every save recomputes and stores the real totals on the server.

### 6.2 Send
`DRAFT → SENT` in one transaction behind advisory locks: validate (≥ 1 line, future `validUntil`, stored totals equal a
fresh calculation), set `sentAt`, log `QUOTATION_SENT` on the source. The UI then offers a **prepared message** (Copy /
Open WhatsApp to the customer's number). V1 sends nothing by itself. The message always gives **Shaadi Shopping's own
number**, never a venue's, and never uses the word "marketplace". After the send the source moves to `QUOTATION_SENT`
**only if the pipeline state machine allows it from its current stage**; the response reports `stageAdvanced`, and a refusal
never fails the send.

**Open, then confirm (29 Sep 2026).** Opening WhatsApp is not sending: the browser can block the tab, WhatsApp may not
be logged in, or nobody presses Send — yet the quote used to be marked SENT the moment WhatsApp opened (found on
QTN-202609-0002: "sent" in the CRM, never received). Now the workspace works in two steps (`lib/crm/whatsappConfirm.ts`):
1. **Open WhatsApp with the quote** opens WhatsApp with the message (or copies it when WhatsApp can't be opened) and
   records **nothing**.
2. A bar asks **"Did you press Send in WhatsApp?"** — **Yes, it's sent** calls `/send` (the send above, unchanged);
   **Not yet** leaves the quote a draft. Editing the draft after opening WhatsApp cancels the question (the message no
   longer matches what was opened), so a changed quote can't be marked sent by mistake.
3. **Already sent it? Mark as sent** (on a ready draft, with a confirm prompt) covers a page reload before confirming.

Follow-ups work the same way: only "Yes" logs *"Follow-up sent on WhatsApp (confirmed by staff)"* and counts it. The
activity now reads *"Quotation … sent (confirmed by staff) — …"*; older entries (from before this change) are shown as
*"Quotation marked as sent (WhatsApp opened — delivery not confirmed)"* — the stored history is not rewritten. Delivery
itself still can't be known without the WhatsApp Business API; the operator's confirmation is the signal.

### 6.3 Accept / reject (decided — §11 Q1: staff-recorded in V1)
Staff record the customer's answer **on their behalf**: channel (WhatsApp / phone / in person / other) and an optional
note for an acceptance, a reason for a rejection; the system stores who and when. Acceptance is refused once
`validUntil` has passed (an unmarked expiry is caught and persisted at that moment). The customer has no login at quote
stage, so this mirrors how the sale really happens. **No customer login and no customer accept link in V1.**

### 6.4 Create Booking from an accepted quotation
`POST /api/quotations/[id]/create-booking`, available only on `ACCEPTED`. Creates a `Booking` (`NEW`) with `quotationId`
(unique → a second attempt fails cleanly, at a locked check and again at the database), the source's
`enquiryId`/`consultationId`, and `BookingItem`s copied from the quote lines (`price = unitPrice`, `quantity`). **Prices
come from the quote, not from `VendorPackage`** — the negotiated price, unlike the marketplace cart path in
`bookingService.create`. `Booking.total = quotation.total` (discount/tax live on the quote, linked).
- Client name, phone, city, guest count and event type come from the enquiry/consultation; staff supply **only what is
  missing** (optional `weddingDate`, `guestCount`, `weddingType`, `city`).
- **Dates:** `Enquiry.eventDate` and `Consultation.weddingDate` are free text, and JS parses typos like "20 October 20202"
  into a valid date 18,000 years away. Only an **exact, plausible `YYYY-MM-DD`** (years 2020–2100, no rollovers such as
  31 Feb) is trusted; otherwise the request fails with a clear message and staff enter the date — so a booking can never
  get stuck at conversion for lack of one.
- **Lines:** a line with a vendor takes that vendor's name and category; a custom line becomes a `"To be assigned"` item
  (`lib/booking/unassigned.ts`) and conversion turns it into an "Assign a vendor" task. A vendor that has since been removed
  is an error, never silently turned into an unassigned line.
- Lead-sourced quotations are **not** booked here — a lead converts to a wedding through the CRM.
- The event is logged on the source. Confirming the booking uses the existing `PUT /api/bookings/[id]` →
  `convertBookingToWedding`; the panel's **Confirm booking & create wedding** button calls exactly that.

### 6.5 Pipeline coupling (CRM)
**Decided (§11 Q2): `QUOTATION_SENT → WON` is allowed when an accepted quotation exists.** Enforced **on the server**:
`lib/crm/pipeline.ts` gains `canTransitionWithContext` / `allowedNextStages`, and `leadWorkspaceService.transitionStage`
looks up an `ACCEPTED` quotation in the database for exactly that one move and refuses it otherwise, with a message
pointing to recording the acceptance (or moving via Negotiation). The base transition map is **unchanged**. The stage
control's "Booked" (`WON`) option is display-only, fed by a `hasAcceptedQuotation` flag the server puts on the workspace;
the frontend can never change the stage on its own.

### 6.6 Automatic advance invoice — inside conversion
`ensureAdvanceInvoice(tx, { wedding, quotation, client, actorId })` (`services/advanceInvoice.service.ts`) is called from
**both** conversion paths after the Wedding and its events exist, **inside the existing transaction and advisory lock**:

- **Booking path** (`convertBookingToWedding`): quotation = `booking.quotationId`.
- **CRM path** (`convertLeadToWedding`): the source's `ACCEPTED` quotation, if any.

Rules (pure decision in `lib/quotation/advanceInvoice.ts`):
1. Quotation missing or not `ACCEPTED` → nothing. `advanceAmount = 0` → nothing.
2. `quotation.advanceInvoiceId` already set → nothing (**idempotent**; `advanceInvoiceId` is `@unique`).
3. Otherwise create one `Invoice` in `DRAFT`: client name/phone/email/city from the booking or the converting source,
   `eventDate`/`eventType` from the wedding, **one line** "Advance — QTN-…" for `advanceAmount`, `total = advance`,
   `discount = 0`, **`gstEnabled = false`, `gstAmount = 0`** (**decided — §11 Q4: no tax in V1**; nothing about GST is
   invented, revisit after accounting/CA confirmation), a note naming the quote and its total; store its id in
   `quotation.advanceInvoiceId`; log `INVOICE_CREATED` on the wedding.
4. **The Razorpay payment link is not created here.** It is an external call that must never run inside a database
   transaction; staff use the existing "Create payment link" action on the invoice. The balance invoice stays manual.
5. **Atomic:** if any of this fails, the **whole conversion rolls back** — a wedding never exists without the invoice its
   accepted quotation promised — and the same call can simply be retried.
6. Not retroactive: weddings converted before this shipped get no advance invoice.

```
Enquiry/Consultation ──create──▶ Quotation DRAFT ──send──▶ SENT ──accept──▶ ACCEPTED
                                                                              │ create booking
                                                                              ▼
                                                                    Booking NEW ──confirm──▶ CONFIRMED
                                                                              │ convertBookingToWedding (tx + lock)
                                                                              ▼
                              Wedding + events + vendor bookings + tasks + advance Invoice (DRAFT)
                                                                              │ staff: Create payment link (manual)
                                                                              ▼
                                                                      Razorpay webhook → Payment
```

## 7. Changes to existing code (all done, each with a test)

| # | Change | Status |
|---|---|---|
| 1 | Conversion set `agreedPrice: item.price` and ignored `quantity` — "500 plates × ₹800" became a ₹800 vendor booking. Now `price × quantity` (`lib/booking/unassigned.ts`, `agreedPriceFor`). | **Done — S3.** Regression-checked: with the fix reverted, the new tests fail. |
| 2 | Invoice and wedding numbers were count-then-insert, which collides when two transactions run at once (failing one conversion once the invoice lives inside it) and can duplicate after a delete. Now **highest existing + 1 under a transaction-scoped advisory lock** (`lib/numbering.ts`, `services/documentNumber.service.ts`) for `INV-`, `WED-` and `QTN-`. | **Done — S1 (`QTN-`), S4 (`INV-`, `WED-`).** Limit: correct up to 9,999 per bucket (text ordering). |
| 3 | A quote line with no vendor reused the "vendor no longer exists" wording. Now "No vendor assigned yet…" plus an "Assign a vendor" task; the original wording is kept for a genuinely removed vendor. | **Done — S3.** |
| 4 | `Booking.quotationId`, new `ActivityType` values, `SUPERSEDED`, hand-written DB guarantees. | **Done — S1.** |
| 5 | `QUOTATION_SENT → WON` only when the server finds an `ACCEPTED` quotation. | **Done — S2.** |
| 6 | **Conversion transactions get `maxWait 10 s / timeout 30 s`** — Prisma's default 5 s interactive-transaction limit expired when a second conversion waited on the numbering lock ("Transaction API error"), found by testing on staging. | **Done — S4.** New. |
| 7 | New `ValidationError` (400) and `ConflictError` (409) so quotation rules return honest status codes. | **Done — S1.** |

## 8. API (as built — all `requireRole(ADMIN_ROLES)`; Zod schemas; `handleApiError`)

| Method & path | Purpose |
|---|---|
| `GET /api/quotations?sourceType=&sourceId=` | list for a lead/enquiry/consultation (`sourceType` = `LEAD` \| `ENQUIRY` \| `CONSULTATION`) |
| `POST /api/quotations` | create a DRAFT (`sourceType`, `sourceId`, items, discount, tax, advance, …) |
| `GET /api/quotations/[id]` | detail with items, computed balance, linked booking and advance invoice |
| `PATCH /api/quotations/[id]` · `DELETE /api/quotations/[id]` | edit / delete a DRAFT only |
| `POST /api/quotations/[id]/send` | `DRAFT → SENT`; response includes `stageAdvanced` |
| `POST /api/quotations/[id]/revise` | new draft from a sent / rejected / expired quotation |
| `POST /api/quotations/[id]/accept` | body `{ channel, note? }` |
| `POST /api/quotations/[id]/reject` | body `{ reason }` |
| `POST /api/quotations/[id]/create-booking` | from `ACCEPTED` only; optional `{ weddingDate, guestCount, weddingType, city }` |

**400** `ValidationError` / Zod (`issues` name the field) · **401** no session · **404** not found · **409** `ConflictError`
(wrong state, already booked, duplicate) or `ConversionLockedError`. Responses keep the `{ success, data | error }` shape.
`InvalidTransitionError` still maps to 400 (unchanged; audit §7 P2) — quotation conflicts use the new 409 class.

## 9. UI (as built — human language, one primary action per screen)

- **Where:** a **Quote** panel in the CRM lead workspace (`components/crm/workspace/QuotationPanel.tsx`), shown for every
  source type — Enquiry, Consultation and Lead — not on the admin enquiry cards as first sketched. It becomes read-only once
  the source converts to a Wedding.
- **Editor:** lines (description, function, quantity, price) → discount, valid until, advance (₹ or 25/30/50 %) → optional
  typed tax amount → terms and internal note → a live **Total · Advance · Balance** strip (preview only).
- **Actions by status:** Draft — *Send quote · Edit · Delete draft / Discard revision*; Sent — *Copy message · Open WhatsApp ·
  Customer accepted · Customer declined · Revise*; Accepted — *Create booking* (prefilled from the source; asks only for what
  is missing), then *Confirm booking & create wedding*, and the advance invoice number once it exists; Declined / Expired —
  *Revise*.
- The stage control offers **Booked** from *Quotation Sent* only when the server reports an accepted quotation.
- After conversion, the Wedding Workspace Finance panel shows the advance invoice with the existing **Create payment link**
  action. Terms shown: *Quote, Advance, Balance, Valid until* — never `QuotationStatus`/`advanceInvoiceId`.
- Type-checked, linted and built, but **not yet clicked through in a browser**; mobile layout uses responsive grid classes
  and is unverified.

## 10. Security

Staff-only V1 (`ADMIN_ROLES`; the SUPER_ADMIN / SALES / OPERATIONS split is open audit decision #4). Quotes contain pricing,
so **no public route exists**; a later customer link would need an unguessable token, a read-only view, a rate limit and
expiry. Every mutation writes `ActivityLog` (who/what/when). Money is validated on the server and by database `CHECK`s; a
client-sent total is never read.

## 11. Decisions (confirmed 20 Sep 2026)

| # | Question | Decision | As built |
|---|---|---|---|
| Q1 | Who records acceptance in V1? | **Staff record it** on the customer's behalf (WhatsApp / phone / in person). ~~No customer login or accept link at this stage.~~ **Reversed 29 Sep 2026 (Step 6, D1):** the couple can also accept through a secret proposal link; staff recording stays. Both go through the same `accept`. Still no customer login. | `accept` with channel + note; §6.3; §15 |
| Q2 | Allow `QUOTATION_SENT → WON` when an `ACCEPTED` quote exists? | **Yes**, verified **server-side**. | §6.5; tested against the real database |
| Q3 | Advance entered as fixed ₹ or %? | *Not asked; proceeded on the recommendation:* store the ₹ amount; the editor offers % shortcuts that fill it. Change on request. | 25 / 30 / 50 % buttons |
| Q4 | Tax on the automatic advance invoice | **No tax in V1** — `gstEnabled = false`, `gstAmount = 0`. Revisit after accounting/CA confirmation. | §6.6 |
| Q5 | Quotes from Leads? | *Not asked; proceeded on the recommendation:* the API accepts them. **Deviation:** the panel appears for Leads too (§14). Booking from a lead quote is not offered (§6.4). | §9 |

Standing rules from the audit, all honoured: `agreedPrice` respects quantity; invoice numbering made race-safe **before** the
invoice is created transactionally; **payment-link creation stays outside the database transaction**; **no parallel approval
structure**; **no manual database repair** (tracked migrations only: schema → migration → staging → tests → production).

## 12. Tests

**Committed (`bun test`: 531 pass across 46 files at S4; `main` baseline 274 / 31):**
- **Unit:** money totals (limits, overflow, discount/advance bounds); race-safe number generators (lock before read, highest + 1);
  status rules (send / accept / reject / revise / edit / delete / book); pipeline rule (`QUOTATION_SENT → WON` only with context,
  base map unchanged); booking plan (dates, vendors, unassigned lines, overrides); advance-invoice decision and plan; the customer
  message; the Zod schemas.
- **Route:** every quotation route — 401 without a session, schema errors return `issues`, service errors map to 400/404/409, a
  client-sent total never reaches the service.
- **Conversion (mocked, existing pattern):** advance invoice created once, after the wedding, inside one transaction, no tax, no
  network call; skipped when not accepted / zero advance / already created; failure aborts the conversion; retry creates nothing;
  both conversion paths; wedding-number bucket lock ordering; `agreedPrice × quantity`; vendor-less wording.

**Verified against the real staging database (temporary scripts, not committed):** 16 database-constraint checks (rolled back) and
19 / 37 / 22 / 23 service checks for S1 / S2 / S3 / S4, including **3 simultaneous creates, sends, accepts, revisions and
create-booking calls → exactly one succeeds**, **two different weddings converting at once → both succeed with distinct wedding and
invoice numbers**, the server-refused stage jump, lazy expiry, and a **forced failure that rolls the whole conversion back and then
succeeds on retry**. Every script restored staging (table counts identical before and after).

**Still to do (S5, needs the real-database harness — audit P0-6):** turn those checks into committed, repeatable tests, and add the
Golden-test steps *Create Quotation → Approve → Create Booking → Confirm → Create Wedding → advance Invoice exists → Record/verify
payment* (payment after the wedding, per the decision).

## 13. Build status

| Slice | Content | PR | Status |
|---|---|---|---|
| **S1** | Migration (model, items, CHECKs, partial unique indexes), totals, race-safe `QTN-` numbering, draft create / edit / list / delete, Lead/Enquiry/Consultation delete guards, `ValidationError` / `ConflictError`, CRM panel | #105 | Built; PR open |
| **S2** | Send / revise / accept / reject / expire, activity trail, prepared message, **server-verified `QUOTATION_SENT → WON`** | #106 (stacked) | Built; PR open |
| **S3** | Booking from an accepted quotation, `agreedPrice × quantity`, vendor-less line wording | #107 (stacked) | Built; PR open |
| **S4** | **Automatic advance invoice** in both conversions, race-safe `INV-` / `WED-` numbering, conversion transaction timeouts | #108 (stacked) | Built; PR open |
| **S5** | Committed real-database concurrency tests + Golden-test steps, docs (`ROLE_PERMISSION_GUIDE`, testing guide) | — | Not started |

**Merge gate:** the stack merges in order #105 → #106 → #107 → #108. Production deploys from `main`, so **S1's migration must be
applied to `shaadishopping-prod` first** (20/20 → 21/21) — same order as PR #101. It has not been applied. S2–S4 add no migration.

## 14. Deviations from the original design (for reviewers)

1. **Revision timing.** Designed: the old quote becomes `SUPERSEDED` when the revision is *sent*. Built: when the revision draft is
   *created*, because the "one open quotation per source" database rule makes a draft and a sent original mutually exclusive;
   discarding the draft restores the original (§3). Revisions are also allowed from `REJECTED` / `EXPIRED`, and each revision gets
   its own quotation number.
2. **List endpoint.** Designed `?enquiryId|consultationId|leadId=`; built `?sourceType=&sourceId=` (reuses the CRM's existing
   `SourceType`).
3. **UI location and Leads.** Designed on the admin enquiry/consultation cards, Leads API-only; built in the CRM lead workspace for
   all three source types.
4. **Numbering scope.** Designed race-safe invoice numbering; built for invoices, weddings and quotations alike (one shared
   mechanism).
5. **Conversion transaction timeouts** were not in the design; added after the staging run showed the 5 s default expiring (§7 #6).
6. **Extra database guarantees** beyond the design: money and item `CHECK`s, `ON DELETE RESTRICT` on the source FKs, and the
   empty-table migration guard.
7. **Money limits** (§5) and "a draft needs at least one line; `validUntil` is required only to send" were not specified originally.
8. **Booking creation** accepts optional overrides and refuses unclear source dates (§6.4) — the design only said the data comes from
   the source.

## 15. Proposal link (Phase 2 Step 6, PR 1 — built 29 Sep 2026)

The **Wedding Proposal** is the couple-facing presentation of the current Quotation behind a secret link. It is **not a new
model**: it is a presentation / access / action layer over the existing Quotation, and it reuses `quotationService.accept`,
`revise` and `createBooking` unchanged. Vendor view (Vendor OS) is PR 2 and not built here.

### 15.1 What the couple can do

| Quotation | Page shows | Actions |
|---|---|---|
| SENT, before valid-until | The proposal | **Accept** (after ticking "I agree to the terms") · **Request changes** (free-text note, max 1000) |
| SENT past valid-until, or EXPIRED | The proposal + "This proposal has expired" | none — contact us |
| ACCEPTED | The proposal + thank-you (no time limit) | none |
| DRAFT / SUPERSEDED / REJECTED / revoked / unknown / malformed token | One generic "This link is no longer valid" page — it never says which | none |

What the page shows is an explicit allow-list (`toCustomerProposal`, `lib/quotation/proposal.ts`): couple name, wedding
date / guests / city / event type, lines (category, function, description, vendor **name**, qty × price), subtotal, discount,
GST only when charged, total, advance, inclusions, exclusions, terms, validity, number + version. **Never** internal notes,
ids, the token hash, or the customer's phone.

### 15.2 Data (migration `20260929120000_add_quotation_proposal_link` — additive only)

`Quotation`: `inclusions`, `exclusions` (shown on the proposal; copied into a revision), `customerTokenHash` (unique),
`customerTokenCreatedAt`, `customerViewedAt`, `changesRequestedAt`, `changesRequestNote` (never copied into a revision).
`ActivityType`: `QUOTATION_CHANGES_REQUESTED`, `PROPOSAL_VIEWED`.

### 15.3 Decisions (approved 29 Sep 2026)

| # | Decision |
|---|---|
| D1 | Online **and** staff acceptance, both through the same `accept` logic (reverses Q1 in §11). |
| D2 | Token = 32 random bytes (43 URL-safe chars). Only its **SHA-256 hash** is stored. The URL is shown to staff **once**, when created; it cannot be retrieved — "Create a new link" replaces it (the old one stops working). |
| D3 | Request changes moves the CRM stage `QUOTATION_SENT → NEGOTIATION` and **never modifies the quotation content**. Staff answer with a normal revision. |
| D4 | The vendor view lives in Vendor OS — PR 2. **Built (PR #135):** read-only, accepted proposals only — see 04-vendor-os.md §8. |
| D5 | States as in §15.1 (expired shows an explicit expired state; accepted stays viewable with no cut-off). |
| D6 | Only the **first** view is tracked (`customerViewedAt` + one `PROPOSAL_VIEWED` activity). Link-preview bots (WhatsApp, Facebook, Telegram, Slack, crawlers) do not count. No other analytics. |
| D7 | Discarding a revision draft restores the predecessor's status but **not** its link (the link was cleared at revision time). |
| D8 | Inclusions / exclusions are quotation-level text fields. |
| D9 | Two PRs: PR 1 = customer link (this section); PR 2 = vendor proposals. |

### 15.4 Review resolutions

| # | Resolution |
|---|---|
| C1 | `ONLINE` is a separate `ONLINE_CHANNEL`, not one of the four staff `ACCEPTANCE_CHANNELS` — staff cannot pick it, the staff accept schema is unchanged. |
| C2 | Revising a SENT quotation clears the predecessor's `customerTokenHash` in the same update that marks it SUPERSEDED, so the old link can never revive (even if the draft is discarded — D7). |
| C3 | `revise` copies inclusions/exclusions; token / view / change-request fields are never copied. |
| C4 | Request changes uses the existing commercial-event machinery: new event `CHANGES_REQUESTED` (same stage move as `QUOTE_REVISED`). |
| C5 | Expired SENT proposals show the explicit expired state (the lazy `expireOverdue` flip runs first). |
| C6 | Google Analytics is not loaded on `/proposal` (`components/GoogleAnalytics.tsx`), so the URL is never reported as a page address. `Referrer-Policy: no-referrer` (header + page metadata). |
| C7 | The lead-capture popup never opens on `/proposal`. |
| C8 | Acceptance is committed first. If the automatic booking cannot be created (e.g. no clear wedding date), the couple still sees *Accepted*; staff use the existing *Create booking* action. |
| C9 | Online accept is idempotent: an already-accepted proposal returns "accepted" without calling `accept` or `createBooking` again; a racing request that loses the lock is treated as already accepted. `Booking.quotationId` stays unique, so a duplicate booking is impossible. |
| C10 | Couple/wedding facts come from the exported `bookingSourceFacts`; the phone is dropped by the allow-list. |

### 15.5 Protection

- Token checked for shape before any lookup; unknown tokens get the same generic page as revoked ones.
- Rate limits (existing `login_attempts` limiter): accept + request changes 10 / 15 min per IP. The page itself counts
  only **failed lookups** (malformed / unknown / revoked link): 30 / 15 min per IP, checked before the lookup. Opening a
  valid link writes no rate-limit row (30 Sep 2026, `lib/quotation/proposalViewGate.ts`) — its only write is the one-time
  first view (D6).
- `noindex, nofollow` (header + metadata), `robots.txt` disallow, `no-referrer`, page is `force-dynamic` (never cached);
  API responses `Cache-Control: no-store`.
- Accept requires `agreeToTerms: true` in the request body.
- Online acceptance and change requests have no staff actor (`actorId = null`); the activity text says it came from the proposal link.

### 15.6 Staff side

On the quotation card (SENT and still valid): **Create proposal link** → the URL is shown once with *Copy* and *Copy WhatsApp
message with link* (nothing is sent automatically) · **Create a new link** · **Turn off link**. The card shows "Opened by the
couple on …" and, when the couple asked for changes, their note; the Next action becomes **Revise quote**. Editor has
*What's included* / *What's not included*.

### 15.7 Not built (by decision)

Payment gateway / UPI proof, automatic WhatsApp or email, customer login, PDF, AI, vendor approval workflow, e-signature, a
separate Proposal table, line-by-line counter-offers, analytics beyond the first view.

## 16. Customer Wedding Proposal (Step 7 — 29 Sep 2026)

The proposal page (§15) used to read like a basic quotation viewer: lines such as "venue — 1 × ₹50,000". Inspection
showed the page was faithful to the data — the lines themselves carried only raw service keys, no vendor and no
function, because (a) pre-fill copied the consultation's service keys as descriptions, (b) a vendor chosen on the
consultation *after* the draft was made never reached it, (c) the editor had no vendor field. Step 7 fixes both sides,
**without a migration** (the line already has `vendorId` and `functionLabel`).

**Data side (staff):**
- One shared label map, `lib/serviceLabels.ts` (moved from the consultation route, which now imports it). Pre-fill
  writes "Venue", "Photography & Video" … instead of `venue`, `photo-video`; unknown text is kept as written.
- The quote editor has a **vendor picker per line** (the existing admin vendor search) and offers the consultation's
  choice for that service as a one-click suggestion ("Use 7 Vachan — selected on the consultation").
- The function field is labelled "Function (e.g. Wedding, Mehndi)"; the card shows each line's vendor and function.

**Couple side (`/proposal/[token]`):**
- Top: couple, date, guests, city, **Venue** (only when exactly one venue line names a vendor — never a generic
  "venue"), number, version, valid-until, and a status in plain words (Awaiting your response / Changes requested /
  Accepted / Booked / Expired), then the next step in one sentence.
- One card per service: the service, **who provides it**, the function, quantity × price and line total. Older lines
  stored with a raw key are displayed by their label; stored data is not changed.
- For a linked **PUBLISHED** vendor: their public profile only — area and city, category, main photo, description
  (shortened), features under "About [vendor]" (never under "Included"), guest capacity and venue type (venues only),
  rating (only with reviews) and a "View profile" link. A vendor not published shows its name only.
- Grouped by function only when **every** line has one; otherwise one list in the quote's order.
- "What's included / not included / terms": the quotation's own fields, only when filled in.
- **Your confirmed vendors**: once accepted and the booking became a wedding — CONFIRMED vendor bookings on that
  wedding only (name, category, function, date, venue); **no prices** are read or shown.
- The site's Navbar, Footer, contact banner and cart button are not shown on `/proposal` (a path check in each,
  like `/admin`); `app/layout.tsx` is unchanged. The page has its own small Shaadi Shopping bar.

**Never shown:** vendor owner name/phone/email, bank details, the vendor's agreed price, payouts, commission,
declined/pending/cancelled vendor bookings, internal notes, CRM data, acceptance details, the token hash, the
customer's phone. Not in Step 7 (no migration): package link, per-line inclusions, per-guest vs package pricing.

## 17. Proposal vs detailed quotation (Roadmap 1.2 — 30 Sep 2026)

Master doc §16, §45 and Decision 10: the proposal and the detailed quotation are **separate experiences**. The first
view must be visual and curated and must not overwhelm the couple with accounting. Built on the same link, **without
a migration** and without API changes.

**One link, two views** (`/proposal/[token]`, tabs "Your proposal" / "Detailed quotation"). The view lives in the URL
hash: `#quotation` opens the detailed quotation directly, so staff can send that link when a couple asks for the
numbers. Switching views makes no request, and opening a valid link still writes nothing (§15.5).

**Your proposal** (the default view):
- A hero with the couple, date, guests, city, venue, status, number, version and valid-until.
- One large card per service with the vendor's public photos (main photo plus up to 6 gallery photos, as a
  thumbnail strip), the video tour link, the about text, features, rating and "View full profile".
- **Key commercial information only**: the price for each service ("For this service"), plus an "At a glance" card with
  the total and the advance. No quantity × unit price, subtotal, discount or GST.
- "Your confirmed vendors" (unchanged from §16).
- "Review quotation & accept", and "Request changes or another option" with three quick starts ("Show me another
  option", "I have a question", "Change something else"). These only start the note; the couple's own words are sent
  to the existing request-changes endpoint.

**Detailed quotation:**
- A table of every line: name, service, description, function, quantity, unit price and amount. On a phone the
  quantity and unit price fold under the name.
- Subtotal, discount, GST, total, advance and **balance** (total − advance, computed on the page, never stored).
- Inclusions, exclusions and terms, then **Accept**. The tick box reads "I have read this quotation and agree to its
  terms". Accept appears only here, after the terms.
- **Download / print**: the browser's print dialog (Save as PDF on a phone). The print layout has a plain header
  (Shaadi Shopping, quotation number, couple, date, guests, venue, version, validity, phone) and hides the hero,
  tabs and buttons.

**Data added to the allow-list** (`toProposalVendor`): `gallery` and `video`, for **PUBLISHED** vendors only, the
same media their public page already shows. Only https links are allowed; the main photo is not repeated; at most 6
photos. Nothing commercial or private is added.

**Tests:** `lib/quotation/proposalView.test.ts` (the proposal view carries only the total and advance; the quotation
adds up: subtotal − discount + GST = total and balance = total − advance; `#quotation` tab choice; quick starts),
`lib/quotation/proposal.test.ts` (gallery and video: https only, deduplicated, capped, published only), and
`lib/quotation/proposalPage.test.ts` (on the page source: the proposal panel has no breakdown and no Accept; Accept
appears once, in the quotation, after the terms; the quotation has the table, summary, inclusions and print).

**Not in 1.2:** vendor package lists on the proposal (their listed prices would differ from the quoted price), a
server-generated PDF, "show interest" per vendor, and readiness checks before sending (§46).

## 18. "Add an event" on a venue's own proposal (Phase C — 5 Oct 2026)

A venue lists what it offers for each wedding function on its **What we offer** screen (`/vendor/offerings`,
table `business_offerings`). On the couple's link for **that venue's own quotation**, while the proposal is open,
the "Your proposal" view shows an **Add an event** card above "Request changes":

> Since 7 Oct 2026 the list is one price list sorted by kind (04-vendor-os.md §12). An item marked "Any function" can be
> ticked for whichever function the couple asks to add — when the list has such items, every function is offered. Hidden items
> are never shown.

1. The couple taps a function the venue has something listed for (Haldi, Reception …).
2. They see the venue's list for it with **starting prices** ("from ₹25,000", "from ₹450 per plate") and tick what
   they want. Ticking nothing is allowed; a short note is optional (500 characters).
3. "Ask to add Haldi" sends it to `POST /api/proposal/[token]/add-event` — body `{ function, offeringIds?, note? }`.

**It is a change request, nothing more** (decision D3 still holds). The quotation's lines, prices and status are not
touched. The request is written the same way "Request changes" is: appended to `changesRequestNote`, one
`QUOTATION_CHANGES_REQUESTED` timeline entry ("The couple asked to add Haldi on proposal …"), and the stage moves to
Negotiation. The venue sees it on the enquiry as "asked for changes" and answers with a new version, where the
one-tap lines of the quotation form already carry the function. **No migration.**

**Rules**
- Only a venue's own quotation shows the card. A Shaadi Shopping proposal has no price list, so `addable` is empty
  and the endpoint refuses.
- Only an OPEN proposal: an accepted or expired one shows nothing and answers 409; a dead link answers the one
  generic 404.
- The sentence the venue reads is built on the server from **the venue's own rows**: a ticked id counts only if it is
  on this venue's list for that function. Another venue's row, another function's row or a made-up id is ignored, and
  no name or price is ever taken from the request.
- A function the venue has nothing listed for is refused (400) — the couple uses "Request changes" for that.
- Same protection as the other two actions: the shared per-IP limit, `no-store`, `noindex`, and the route runs as the
  business that owns the quotation.

**Allow-list:** `CustomerProposal.addable` — per function: its label and, for each offering, the name, the price in
words and the row id (used only to say which ones were ticked).

**Tests:** `lib/quotation/proposal.test.ts` (grouping, request validation, the sentence),
`services/proposal.service.test.ts` (what each kind of proposal shows; the request is recorded without touching the
quotation; foreign and made-up ticks ignored; closed and dead links), `app/api/proposal/[token]/routes.test.ts`
(status codes, headers, rate limit) and `tests-db/venue.offerings.test.ts` (two real venues: the couple sees only this
venue's list, a tampered tick for the other venue's row is dropped, the venue sees the request).

**Not built:** adding the lines to the quotation automatically, and choosing a quantity or a date per function.

## 19. The Shaadi Shopping section on a venue's own proposal (Phase C — 5 Oct 2026)

A venue's own proposal link is the venue's page: its name in the header and its own number for questions (D8). At the
bottom of the "Your proposal" view, below the venue's "Questions?" line and above "Powered by Vivah OS", there is one
clearly separate card, **The rest of your wedding** — Shaadi Shopping's offer to plan everything around the venue
(decoration, photography, mehndi, makeup …) around the couple's guests and budget.

- **Two actions only:** "WhatsApp Shaadi Shopping" and "Call +91 76460 28228". This card is the only place a venue's
  link carries Shaadi Shopping's number; every other call or WhatsApp link on the page stays the venue's.
- **What the WhatsApp message says:** "Namaste Shaadi Shopping, I am planning my wedding with ‹venue› and would like
  help with the rest of it." It names the venue only — never the couple, the quotation number or the link.
- **It says who is who:** "Shaadi Shopping is a separate service. Your quotation on this page is with ‹venue› — for
  anything about it, please contact ‹venue›."
- **Where it shows:** on a venue's own proposal in every state (open, accepted, expired), on the proposal view only —
  never beside the detailed quotation's numbers, and never in print. A Shaadi Shopping proposal has no such card.
- **No data, no request, no migration:** the card is built on the page from the brand already on the allow-list
  (`shaadiSection` in `lib/quotation/proposalView.ts`). Tapping it records nothing.

**Tests:** `lib/quotation/proposalView.test.ts` (none for Shaadi Shopping's own proposal; always Shaadi Shopping's
number, never the venue's; the message) and `lib/quotation/proposalPage.test.ts` (venue links only, proposal view only,
not printed, after the venue's contact line).

**Not built:** a way for a venue to turn the card off, and counting how many couples tap it.

## 20. Customer payment by UPI, payment proof and receipts (Roadmap 1.3 — 3 Oct 2026)

> **Brought up to date with record ownership on 6 Oct 2026.** This section was written as §18 before venues had their own
> quotations; "Add an event" and the Shaadi Shopping section took §18 and §19. Two rules were added when it was merged:
> - **Who is paid.** On Shaadi Shopping's own quotations the UPI payee is Shaadi Shopping's (`SHAADI_UPI_ID`) and its staff
>   verify each claim. A **venue's own** proposal link never shows that payee: a venue's customer pays the venue. Since
>   11 Oct 2026 such a link shows the venue's own payee (its UPI ID from Settings) and the venue checks each claim inside
>   Vendor OS — 04-vendor-os.md §17.
> - **Ownership:** `PaymentSubmission` is a child of `Quotation` in the ownership guard (`lib/ownership/owned.ts`); the couple's
>   route runs as the business that owns the quotation and the staff routes as Shaadi Shopping.

Master doc §27 (the couple sees Total → Advance → Paid → Pending → Due date, receipts and transaction history). Built on the
proposal link and on Money v1 (`10-commercial-flow-v1.md`, the 25% rule) — **no second payment architecture**.

**Decisions (approved 1 Oct 2026):** the payments live on the proposal link (no login); the UTR is required and a screenshot is
optional; the same staff who record payments today (SUPER_ADMIN, SALES, OPERATIONS) verify; the UPI ID is read from the environment
and the payment card stays hidden until it is set.

### 18.1 What the couple sees

A third tab, **Payments** (`#payments`), only once the quotation is ACCEPTED. Accepting reloads the page onto it.
- Total · to confirm (25%) · paid · pending · due date (while the date is held: when the 7-day hold ends).
- **Pay by UPI**: the amount (pre-filled with what still confirms the booking, else the balance; they may pay more, up to what is
  due), a QR made on the page from the standard `upi://pay` link (payee, fixed amount, INR, the quotation number as the note), a
  "Pay with a UPI app" button for phones, and the UPI ID and payee name to check.
- **I have paid**: amount, UTR, date paid, optional screenshot (photo or PDF, under 5 MB), optional note.
- "Payments you sent": each claim as *Being checked*, or *Could not be matched* with staff's reason.
- **Receipts**: every payment received (staff-recorded, verified, or Razorpay), one receipt per payment even when it was split across
  the advance and balance invoices (`receiptId`); Download / print prints just that receipt.
- The sentence at the top follows the payments (`paymentsHeadline`): what confirms the booking, how long the date is held, or the
  balance once confirmed.

### 18.2 A claim is not money

`PaymentSubmission` (migration `20261003120000_add_payment_submission`, additive) holds the claim: PENDING → VERIFIED / REJECTED.
Received, Date Held and Confirmed still come **only** from Payment rows. A claim never starts the hold and never confirms anything.

**Verify** (staff, in the Money card in the CRM and in the wedding's Money tab, "Payments to verify") records the Payment through
`recordPaymentForQuotation` — the same path as "Record payment": method UPI, the UTR as its reference, the date the couple paid
(staff may correct the amount and date to what arrived), idempotency key `sub-<submission id>`. So the 25% rule, the hold, the
advance-then-balance split and auto-confirmation are unchanged, the same UTR is never counted twice, and a verify that stopped
half-way is safe to press again. **Not matched** needs a reason, which the couple sees.

### 18.3 Protection

- Public route `POST /api/proposal/[token]/payments`: same per-IP limit as accept / request changes; only on an ACCEPTED proposal;
  amount whole rupees, at most what is outstanding; UTR 6–35 letters/digits; date not in the future nor older than 90 days; at most
  **3 open claims** per proposal; a UTR already claimed or already recorded on this agreement is refused; body over ~5 MB refused
  before it is read.
- Screenshots are **private** Cloudinary assets (`payment-proofs/`, type `private`): no public URL; staff get a signed link valid
  for 10 minutes; the couple never gets one back. If saving the claim fails after the upload, the file is deleted.
- The couple's view is an allow-list (`toProposalPayments`): no staff names, invoice ids, notes or proof files.
- With `SHAADI_UPI_ID` / `SHAADI_UPI_NAME` unset or malformed: no QR, no "I have paid"; the page says to call us.
- Every claim and every refusal is on the CRM / wedding timeline (`PAYMENT_SUBMITTED`, `PAYMENT_SUBMISSION_REJECTED`).

**Tests:** `lib/payments/customerPayment.test.ts` (UPI link, claim validation, receipts, the allow-list),
`services/paymentSubmission.service.test.ts` (a claim is never a payment; duplicates and limits refused before any upload; clean-up;
verify goes through Money v1 with a fixed key and is idempotent; reject), `services/proposal.service.test.ts`,
`app/api/proposal/[token]/routes.test.ts`, `lib/quotation/proposalView.test.ts`, `lib/quotation/proposalPage.test.ts`.

**Not in 1.3:** a payment gateway on the link (Razorpay payment links stay staff-only), automatic bank matching, refunds, payment
reminders, a list of all open claims across customers (they appear on each customer's timeline and Money card), and a Customer
Portal view. Known gap from §16/§17: the proposal and detailed-quotation views still show the quotation's own *advance* as "Advance to
confirm"; since Money v1 the amount that confirms is 25% of the total — the Payments view shows the real figure.

## 21. Completion & review (Roadmap 1.4 — 3 Oct 2026)

> **Brought up to date with record ownership on 6 Oct 2026.** Written as §19 before "Add an event" (§18) and the Shaadi Shopping
> section (§19) existed. Added on merging: reviews are for **Shaadi Shopping's own quotations only** — its staff publish each one, so
> a venue's own proposal link shows no Reviews view and refuses a review; the couple's route runs as the business that owns the
> quotation and the staff routes as Shaadi Shopping.

Master doc §71–72: reviews are linked to completed bookings; after completion, customer → review, for each service.

**Decisions (approved 3 Oct 2026):** couples' reviews are **kept apart** from the hand-entered `Vendor.rating` / `reviewCount` and never
blended; a review is public only **after staff publish it**; couples review **on their proposal link**; only **confirmed vendor bookings**
can be reviewed, one review each.

### 19.1 The couple

Once the wedding made from their booking is **COMPLETED**, the proposal link gets a **Reviews** tab (`#reviews`) and a "Review your
vendors" button: one card per vendor booking with status CONFIRMED or COMPLETED on that wedding — stars (1–5), an optional comment
(under 1,000 characters, no links or phone numbers) and the name to show (their couple name by default). A review can be changed while
it waits for staff; once published or hidden it is final. Their link keeps working after acceptance, and staff can now issue a new one
for an **accepted** quotation if it was lost (the old one stops working, as before) — `canIssueCustomerLink`.

### 19.2 Staff

On a completed wedding's Overview, **Reviews**: every review with its stars, comment, author and status (Waiting for you / Published /
Hidden), **Publish on vendor page** and **Hide** (a hidden review is kept, never deleted, and can be published later), and
**Copy WhatsApp message asking for reviews** — the message points to the link the couple already has; nothing is sent from the app.
Each review and each decision is on the wedding timeline (`REVIEW_SUBMITTED`, `STATUS_CHANGED`).

### 19.3 The vendor's public page

- New section **"Reviews from Shaadi Shopping couples"** (`#couple-reviews`): published reviews only, newest first (up to 20), with
  their own average and count, each marked "booked through Shaadi Shopping". In the hero: "★ 5 · 1 couple review".
- The hand-entered numbers are labelled **"Online rating"** (`ONLINE_RATING_LABEL`, one constant — change it to "Google rating" only if
  that is their source) and shown **only when there is a count**. Before this, a vendor with no reviews showed the default "4.5 (0
  reviews)".
- If the reviews cannot be read, the page renders without them.

### 19.4 Data

Migration `20261003150000_review_moderation` (additive; `reviews` had 0 rows): `ReviewStatus` (PENDING / PUBLISHED / HIDDEN),
`reviews.status / vendorBookingId (unique) / moderatedAt / moderatedById / updatedAt`, `ActivityType.REVIEW_SUBMITTED`.

**Tests:** `services/review.service.test.ts` (rules; nothing until completed; only this couple's own bookings; once per booking, editable
while pending; race; publish / hide; public = published only), `lib/reviews/vendorPage.test.ts` (online rating labelled and gated on a
count; never blended), `services/proposal.service.test.ts`, `app/api/proposal/[token]/routes.test.ts`, `app/vendors/[id]/page.test.ts`,
`lib/quotation/proposal.test.ts` (link rule), `lib/quotation/proposalView.test.ts`, `lib/quotation/proposalPage.test.ts`.

**Not in 1.4:** an automatic review request on completion, vendor replies, reviews of Shaadi Shopping itself, photos in reviews,
relabelling the rating on vendor cards / portfolio / dashboard (they still show the hand-entered number unlabelled), and the vendor
page's JSON-LD `aggregateRating`, which still uses the hand-entered numbers — Google's review-snippet rules expect ratings collected on
the site itself, so it should move to the couple reviews (decision pending).

## 22. GST line by line, and the letterhead (Vivah OS — 6 Oct 2026)

Founder decision, 6 Oct 2026: **GST is not one rate for the whole quotation.** Every line has its own "GST %" box, **empty until
the vendor types a rate** (5, 12, 18, 0.25 …). No rate is hardcoded or defaulted anywhere. The system works out the GST and the
total. Built on a venue's own quotation (`services/venueQuotation.service.ts`); the shared quotation service only carries the rate.

**The arithmetic** (`lib/quotation/lineGst.ts` — one function, used by the form, the server and the couple's page):

| | |
|---|---|
| Amount | how many × price each |
| Discount | the quotation's one discount, **taken off before GST** and spread over the lines in proportion to their amounts (whole rupees that add up exactly) |
| Taxable | amount − the line's share of the discount |
| GST | taxable × the line's rate, rounded to the nearest rupee — **added on top of the price**, never inside it |
| Total | Σ taxable + Σ GST |

Example (the founder's): Decoration ₹1,00,000 at 18% → GST ₹18,000 → ₹1,18,000.

> **Business rule, pending the CA's confirmation (founder, 7 Oct 2026: keep it for now).** The discount coming off before GST, its
> spread across the lines in proportion, GST rounded per line to the nearest rupee, and the split of GST across the invoices (§22.2)
> are how the system works today. They follow the founder's example and ordinary practice. **None of this is confirmed as tax law —
> do not describe it as legally confirmed** to a vendor or a customer until the CA has signed it off.

**Data:** migration `20261006200000_add_quotation_item_gst_rate` — `quotation_items.gstRateBp` (nullable). A rate is stored in
hundredths of a percent (18% = 1800, 0.25% = 25), so no fraction is stored as a float. `null` = no GST on that line. The existing
`Quotation.gstEnabled` / `gstAmount` now hold the **sum of the lines' GST**, so the agreement, the invoice and the 25% rule keep
working unchanged: what confirms the booking is the business's rule on the whole total, GST included.

**The GST number rule** (founder, 5 Oct 2026): a quotation that charges GST cannot be saved until the business has a GST number in
its profile (§04-vendor-os.md §11). The form says so and links to the profile. A quotation with no rate typed needs none.

**The letterhead:** a venue's quotation now opens with who it is from — logo, business name and GST number, from the business
profile — on the venue's own screen, in the bar at the top of the couple's page, above the detailed quotation, and on the printed
header. A line that carries GST shows "+ GST 18% ₹18,000" under its amount, on both sides.

**The form** (phone-first): under each line, a "GST %" box and a small panel that updates as they type — Amount, After discount (when
there is one), GST at x%, Line total. Below the lines: Subtotal, Discount, GST, Total, To confirm the booking.

**Allow-list:** each item on the couple's view gains `gstPercent` (the rate as typed, or null) and `gst`; `brand` gains `logoUrl`
and `gstin` for a venue's own quotation.

**Tests:** `lib/quotation/lineGst.test.ts` (the arithmetic, including the founder's example and discount shares that always add
up), `lib/venue/quotation.test.ts` (the box: blank, valid, not a rate), `services/venueQuotation.service.test.ts` (the GST number
rule, totals, the letterhead), `lib/quotation/proposal.test.ts` (the couple's view) and `tests-db/venue.quotations.test.ts` (a real
venue: refused without a GST number, stored per line, shown to the couple, kept by a revision).

### 22.1 The GST number is frozen on the quotation (founder, 7 Oct 2026)

Every time a venue's quotation is saved, the GST number in the business profile at that moment is copied onto the quotation
(`Quotation.sellerGstin`). The venue's document, the couple's link and the invoices read it **from the quotation** — never from the
profile again. So changing or removing the GST number in the profile later does not change a quotation that already exists. A sent
quotation is never saved again, so its number never moves; a draft takes the profile's number each time it is saved; a revision
starts with its original's number and takes the profile's when it is saved.

A quotation saved before this existed has no frozen number and shows "No GST number on this quotation" — nothing is looked up or
back-filled for it.

### 22.2 GST on the invoices (founder, 7 Oct 2026)

A quotation's invoices each bill a **part** of its total — the amount that confirms the booking, then the balance — and the total
already has the GST inside it. Each invoice therefore carries its part of the GST (`lib/invoice/gstShare.ts`):

| | |
|---|---|
| GST on the first invoice | its amount × the quotation's GST ÷ the quotation's total, to the nearest rupee |
| GST on the balance invoice | the quotation's GST − what the first invoice carried (the two add up exactly) |
| Taxable value | the invoice's amount − its GST |

Stored on the invoice: `subtotal` = taxable value, `gstEnabled`, `gstAmount`, `total`, and `sellerGstin` (the quotation's frozen
number, copied). The venue sees it under **Invoices** on the booking: number, Taxable value, GST, GSTIN, and what has been received.

It applies **only** when the quotation charges GST and carries a frozen GST number. Otherwise the invoice is exactly what it was
("No tax applied") — which today includes every Shaadi Shopping (CRM) quotation: decision Q4 stands for those until the CA decides.

**Data:** migration `20261007200000_add_seller_gstin` — `quotations.sellerGstin` and `invoices.sellerGstin`, both nullable,
additive. Order as always: backup → `prisma migrate deploy` → merge. Merged without it, every quotation and invoice read errors.

**Tests:** `lib/invoice/gstShare.test.ts`, `lib/quotation/advanceInvoice.test.ts`, `lib/invoice/lifecycle.test.ts`,
`services/venueQuotation.service.test.ts` (frozen number) and `tests-db/venue.quotations.test.ts` (a real venue changes then
removes its GST number — the quotation and the couple's link keep the frozen one).

**Not built yet:** GST on Shaadi Shopping's own (CRM) quotation form, which still takes one typed GST amount, and GST on its
invoices; a printable invoice document for a venue's customer, and invoices on the couple's link for a venue's quotation (the
couple's link shows payments only for Shaadi Shopping's own quotations today); a per-rate table on the invoice; HSN/SAC codes;
CGST/SGST/IGST split; rental pricing basis, catering menus and the venue's own UPI on its link (the next slices).

## Edit details on a lead — built 29 Dec 2026

While a deal is being discussed, staff change the lead itself (`lib/crm/editDetails.ts`, `services/leadDetails.service.ts`,
`PATCH /api/crm/leads/[sourceType]/[id]/details`); a new lead is never needed.

- **Quotation in the name of** (`quotationName`): shown on the customer's page and carried by the agreement and invoices; the
  contact stays who enquired, for calls, WhatsApp, the booking and the event.
- **Guests**: the header changes at once; staff tick which per-guest lines take the new count.
- **Event date**: every dated line moves by the same number of days; vendors who had answered are asked again.
- Changed lines go into a new revision (or the open draft). What was sent never changes, and the customer's link stays the same.
- Accepted, or a booking is made: the names and the date can change, until the event is created. The date moves on the same quotation,
  booking and invoice (30 Dec 2026); guests and prices are fixed. The agreement takes the new name; invoices
  already made are not rewritten but get a billing record when they join the event. Refused if a GST tax invoice was issued.
- Once it is an event, the invoice name is changed on its Money tab.
- **Customer is back** (`POST …/come-back`): there is no refund after booking, so a deal closed after acceptance opens again on a new
  date with the same quotation, booking, invoice and payments. A part payment holds the new date from that day. A cancelled event is
  resumed from its own page.
- **Invoice** (`components/crm/workspace/InvoicesBox.tsx`): the quotation's invoices are shown and printed beside it on the lead.
