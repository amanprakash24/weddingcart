-- Invoice lifecycle (Master instruction s.11-13, decisions D2/D5, 6 Dec 2026, PR #288).
-- 1. Agreement invoices (advance / balance / per confirmation) and additional invoices are fixed from the moment they are made;
--    any invoice is final once issued. Nothing it says changes, its lines are written only by the transaction that makes it,
--    and it is never deleted.
-- 2. Payments, payment links and credit notes are never deleted with an invoice (CASCADE -> RESTRICT).
-- 3. A cancellation is its own append-only document (invoice_cancellations); the invoice row is never written for it.
-- 4. Extras and changes after booking (change_requests): an ADDITIONAL invoice exists only when every required party approved.
-- Additive: new types, tables, columns (nullable), triggers and stricter foreign keys. No existing row is changed.
-- (Prisma's diff also shows older drift - PartnerTier / partner_agreements / vendor_bookings.vendorId - not part of this change.)
-- All or nothing: Prisma does not wrap a migration in a transaction, so this one does. If any statement fails, nothing is left behind
-- (no half-made tables or triggers) and the migration can simply be re-run after the cause is fixed. ADD VALUE inside a transaction
-- needs PostgreSQL 12+; no statement below uses the new enum values while this transaction is open.

BEGIN;

-- Supersedes 20261206120000_issued_invoices_frozen (the first version of draft PR #288, never deployed). On a database that ran it,
-- its triggers and helper functions are removed here so the two sets of rules never stand side by side; elsewhere this does nothing.
DROP TRIGGER IF EXISTS invoice_issued_frozen ON "invoices";
DROP TRIGGER IF EXISTS invoice_items_frozen ON "invoice_items";
DROP FUNCTION IF EXISTS invoice_issued_frozen();
DROP FUNCTION IF EXISTS invoice_items_frozen();
DROP FUNCTION IF EXISTS invoice_is_final("invoices");
DROP FUNCTION IF EXISTS invoice_is_generated("invoices");

-- CreateEnum
CREATE TYPE "ChangeRequestType" AS ENUM ('EXTRA_SERVICE', 'MORE_GUESTS', 'UPGRADE', 'OTHER');

-- CreateEnum
CREATE TYPE "ChangeRequestStatus" AS ENUM ('REQUESTED', 'AWAITING_APPROVALS', 'INVOICED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ChangeRequestParty" AS ENUM ('SHAADI_SHOPPING', 'VENUE', 'CLIENT');

-- CreateEnum
CREATE TYPE "ChangeRequestDecision" AS ENUM ('APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ChangeRequestChannel" AS ENUM ('IN_APP', 'PHONE', 'WHATSAPP', 'IN_PERSON', 'EMAIL');

-- AlterEnum
ALTER TYPE "ApprovalSubjectType" ADD VALUE IF NOT EXISTS 'CHANGE_REQUEST';

-- AlterEnum
ALTER TYPE "InvoiceKind" ADD VALUE IF NOT EXISTS 'ADDITIONAL';

-- DropForeignKey
ALTER TABLE "credit_notes" DROP CONSTRAINT "credit_notes_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "payment_links" DROP CONSTRAINT "payment_links_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "payments" DROP CONSTRAINT "payments_invoiceId_fkey";

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "changeRequestId" TEXT;

-- CreateTable
CREATE TABLE "invoice_cancellations" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "change_requests" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "weddingEventId" TEXT,
    "type" "ChangeRequestType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "agreementLine" TEXT,
    "requestedByClient" BOOLEAN NOT NULL DEFAULT false,
    "requestedById" TEXT,
    "status" "ChangeRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "lines" JSONB,
    "subtotal" INTEGER,
    "gstAmount" INTEGER,
    "total" INTEGER,
    "affectsVenue" BOOLEAN,
    "needsShaadiShopping" BOOLEAN NOT NULL DEFAULT false,
    "needsVenue" BOOLEAN NOT NULL DEFAULT false,
    "needsClient" BOOLEAN NOT NULL DEFAULT true,
    "pricedById" TEXT,
    "pricedAt" TIMESTAMP(3),
    "closedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "change_request_approvals" (
    "id" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "party" "ChangeRequestParty" NOT NULL,
    "decision" "ChangeRequestDecision" NOT NULL,
    "channel" "ChangeRequestChannel" NOT NULL,
    "givenBy" TEXT,
    "recordedById" TEXT,
    "recordedByRole" TEXT NOT NULL,
    "recordedByName" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "change_request_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invoice_cancellations_number_key" ON "invoice_cancellations"("number");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_cancellations_invoiceId_key" ON "invoice_cancellations"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "change_requests_number_key" ON "change_requests"("number");

-- CreateIndex
CREATE INDEX "change_requests_weddingId_idx" ON "change_requests"("weddingId");

-- CreateIndex
CREATE INDEX "change_requests_quotationId_idx" ON "change_requests"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "change_request_approvals_changeRequestId_party_key" ON "change_request_approvals"("changeRequestId", "party");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_changeRequestId_key" ON "invoices"("changeRequestId");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "change_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_cancellations" ADD CONSTRAINT "invoice_cancellations_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_requests" ADD CONSTRAINT "change_requests_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_requests" ADD CONSTRAINT "change_requests_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "quotations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_requests" ADD CONSTRAINT "change_requests_weddingEventId_fkey" FOREIGN KEY ("weddingEventId") REFERENCES "wedding_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_request_approvals" ADD CONSTRAINT "change_request_approvals_changeRequestId_fkey" FOREIGN KEY ("changeRequestId") REFERENCES "change_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row rules do not fire on TRUNCATE: every money table refuses it outright.
CREATE FUNCTION money_table_no_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% holds financial records: TRUNCATE refused', TG_TABLE_NAME;
END;
$$;

-- =============================================================================================================================
-- 1. Invoices: final once issued; agreement / additional invoices fixed from the moment they are made; never deleted.
-- =============================================================================================================================
CREATE FUNCTION invoice_is_final(inv "invoices") RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT inv."status" <> 'DRAFT' OR inv."issuedAt" IS NOT NULL
$$;

-- Made from frozen terms: an accepted quotation, a confirmation, or an approved change request.
CREATE FUNCTION invoice_is_generated(inv "invoices") RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT inv."quotationId" IS NOT NULL OR inv."confirmationId" IS NOT NULL OR inv."changeRequestId" IS NOT NULL
$$;

CREATE FUNCTION invoice_lifecycle_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cr RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF invoice_is_final(OLD) OR invoice_is_generated(OLD) THEN
      RAISE EXCEPTION 'Invoice % is issued: it can never be deleted - issue a credit note instead', OLD."invoiceNumber";
    END IF;
    RETURN OLD;
  END IF;

  -- Leaving DRAFT is issuing: the moment is stamped once.
  IF NEW."status" <> 'DRAFT' AND NEW."issuedAt" IS NULL THEN
    NEW."issuedAt" := now();
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- An additional invoice exists only for a change request that every required party approved.
    IF NEW."kind" = 'ADDITIONAL' OR NEW."changeRequestId" IS NOT NULL THEN
      IF NEW."kind" <> 'ADDITIONAL' OR NEW."changeRequestId" IS NULL THEN
        RAISE EXCEPTION 'An additional invoice comes from exactly one approved change request';
      END IF;
      SELECT * INTO cr FROM "change_requests" WHERE "id" = NEW."changeRequestId" FOR UPDATE;
      IF cr."status" <> 'AWAITING_APPROVALS' OR cr."weddingId" IS DISTINCT FROM NEW."weddingId" OR cr."total" IS DISTINCT FROM NEW."total" THEN
        RAISE EXCEPTION 'Change request % is not ready to invoice', cr."number";
      END IF;
      IF (cr."needsShaadiShopping" AND NOT EXISTS (SELECT 1 FROM "change_request_approvals" a WHERE a."changeRequestId" = cr."id" AND a."party" = 'SHAADI_SHOPPING' AND a."decision" = 'APPROVED'))
         OR (cr."needsVenue" AND NOT EXISTS (SELECT 1 FROM "change_request_approvals" a WHERE a."changeRequestId" = cr."id" AND a."party" = 'VENUE' AND a."decision" = 'APPROVED'))
         OR (cr."needsClient" AND NOT EXISTS (SELECT 1 FROM "change_request_approvals" a WHERE a."changeRequestId" = cr."id" AND a."party" = 'CLIENT' AND a."decision" = 'APPROVED')) THEN
        RAISE EXCEPTION 'Change request % is missing an approval: no additional invoice yet', cr."number";
      END IF;
    END IF;
    IF NEW."voidedAt" IS NOT NULL OR NEW."voidedById" IS NOT NULL OR NEW."voidReason" IS NOT NULL THEN
      RAISE EXCEPTION 'A cancellation is its own record (invoice_cancellations)';
    END IF;
    -- Remember, for this transaction only, that it made this invoice: only it may write the lines.
    PERFORM set_config('app.invoices_made', coalesce(current_setting('app.invoices_made', true), '') || ',' || NEW."id", true);
    RETURN NEW;
  END IF;

  -- The old cancellation columns are never written again: a cancellation is an invoice_cancellations record.
  IF (NEW."voidedAt", NEW."voidedById", NEW."voidReason") IS DISTINCT FROM (OLD."voidedAt", OLD."voidedById", OLD."voidReason") THEN
    RAISE EXCEPTION 'Invoice %: a cancellation is its own record - the invoice is never changed', OLD."invoiceNumber";
  END IF;

  IF invoice_is_final(OLD) OR invoice_is_generated(OLD) THEN
    IF (NEW."invoiceNumber", NEW."legacyMongoId", NEW."clientName", NEW."clientPhone", NEW."clientEmail", NEW."clientCity",
        NEW."eventDate", NEW."eventType", NEW."subtotal", NEW."discount", NEW."gstEnabled", NEW."gstAmount", NEW."sellerGstin",
        NEW."total", NEW."notes", NEW."kind", NEW."quotationId", NEW."confirmationId", NEW."changeRequestId", NEW."createdAt", NEW."businessId")
       IS DISTINCT FROM
       (OLD."invoiceNumber", OLD."legacyMongoId", OLD."clientName", OLD."clientPhone", OLD."clientEmail", OLD."clientCity",
        OLD."eventDate", OLD."eventType", OLD."subtotal", OLD."discount", OLD."gstEnabled", OLD."gstAmount", OLD."sellerGstin",
        OLD."total", OLD."notes", OLD."kind", OLD."quotationId", OLD."confirmationId", OLD."changeRequestId", OLD."createdAt", OLD."businessId") THEN
      RAISE EXCEPTION 'Invoice % is issued: what it says can never be changed - issue a credit note or a separate invoice', OLD."invoiceNumber";
    END IF;
    IF (OLD."weddingId" IS NOT NULL AND NEW."weddingId" IS DISTINCT FROM OLD."weddingId")
       OR (OLD."bookingId" IS NOT NULL AND NEW."bookingId" IS DISTINCT FROM OLD."bookingId")
       OR (OLD."customerId" IS NOT NULL AND NEW."customerId" IS DISTINCT FROM OLD."customerId") THEN
      RAISE EXCEPTION 'Invoice % is issued: it cannot be moved to another wedding, booking or customer', OLD."invoiceNumber";
    END IF;
  END IF;

  IF invoice_is_final(OLD) THEN
    IF NEW."status" = 'DRAFT' THEN
      RAISE EXCEPTION 'Invoice % is issued: it cannot go back to draft', OLD."invoiceNumber";
    END IF;
    IF OLD."issuedAt" IS NOT NULL AND NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt" THEN
      RAISE EXCEPTION 'Invoice % is issued: its issue date cannot change', OLD."invoiceNumber";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invoice_lifecycle_rules BEFORE INSERT OR UPDATE OR DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION invoice_lifecycle_rules();

-- Lines of a final invoice, or of one made from frozen terms, are written only by the transaction that made it.
CREATE FUNCTION invoice_items_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv "invoices";
  made_here boolean;
BEGIN
  SELECT * INTO inv FROM "invoices" WHERE "id" = COALESCE(NEW."invoiceId", OLD."invoiceId");
  IF NOT FOUND THEN
    RETURN COALESCE(NEW, OLD); -- a draft invoice being deleted takes its lines with it
  END IF;
  made_here := position(',' || inv."id" || ',' IN coalesce(current_setting('app.invoices_made', true), '') || ',') > 0;
  -- Only the transaction that made the invoice may add its lines (an invoice can be made already issued); after that, a final or
  -- generated invoice's lines never change.
  IF (invoice_is_final(inv) OR invoice_is_generated(inv)) AND NOT (TG_OP = 'INSERT' AND made_here) THEN
    RAISE EXCEPTION 'Invoice % is issued: its lines can never be changed', inv."invoiceNumber";
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId" THEN
    RAISE EXCEPTION 'An invoice line cannot be moved to another invoice';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER invoice_items_rules BEFORE INSERT OR UPDATE OR DELETE ON "invoice_items" FOR EACH ROW EXECUTE FUNCTION invoice_items_rules();

-- =============================================================================================================================
-- 2. Cancellation is its own append-only document.
-- =============================================================================================================================
CREATE FUNCTION invoice_is_cancelled(invoice_id text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM "invoice_cancellations" c WHERE c."invoiceId" = invoice_id)
      OR EXISTS (SELECT 1 FROM "invoices" i WHERE i."id" = invoice_id AND i."voidedAt" IS NOT NULL)
$$;

CREATE FUNCTION invoice_cancellation_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'A cancellation is permanent: % refused', TG_OP;
  END IF;
  SELECT * INTO inv FROM "invoices" WHERE "id" = NEW."invoiceId" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No such invoice'; END IF;
  IF inv."weddingId" IS NULL THEN RAISE EXCEPTION 'Only a wedding''s invoices are cancelled'; END IF;
  IF inv."voidedAt" IS NOT NULL THEN RAISE EXCEPTION 'Invoice % is already cancelled', inv."invoiceNumber"; END IF;
  IF inv."kind" IN ('ADVANCE', 'BALANCE') THEN
    RAISE EXCEPTION 'Invoice % belongs to the agreement: it is not cancelled - issue a credit note instead', inv."invoiceNumber";
  END IF;
  IF NEW."reason" IS NULL OR length(btrim(NEW."reason")) < 3 THEN RAISE EXCEPTION 'Say why the invoice is cancelled'; END IF;
  IF inv."creditedAmount" > 0 THEN RAISE EXCEPTION 'Invoice % has credit notes: it cannot be cancelled', inv."invoiceNumber"; END IF;
  IF inv."amountPaid" > 0 OR EXISTS (SELECT 1 FROM "payments" p WHERE p."invoiceId" = inv."id" AND p."status" = 'SUCCESS') THEN
    RAISE EXCEPTION 'Invoice % has payments: it cannot be cancelled - issue a credit note instead', inv."invoiceNumber";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invoice_cancellation_rules BEFORE INSERT OR UPDATE OR DELETE ON "invoice_cancellations" FOR EACH ROW EXECUTE FUNCTION invoice_cancellation_rules();
CREATE TRIGGER invoice_cancellation_no_truncate BEFORE TRUNCATE ON "invoice_cancellations" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();

-- Payments and credit notes: refused on a cancelled invoice, whichever way it was cancelled.
CREATE OR REPLACE FUNCTION payment_not_on_void_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."invoiceId" IS NOT NULL AND invoice_is_cancelled(NEW."invoiceId") THEN
    RAISE EXCEPTION 'This invoice is cancelled: it cannot take a payment';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION credit_note_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv RECORD;
BEGIN
  SELECT * INTO inv FROM "invoices" WHERE "id" = NEW."invoiceId" FOR UPDATE;
  IF inv."weddingId" IS NULL THEN RAISE EXCEPTION 'Credit notes are only for a wedding''s invoices'; END IF;
  IF invoice_is_cancelled(inv."id") THEN RAISE EXCEPTION 'Invoice % is cancelled: it cannot be credited', inv."invoiceNumber"; END IF;
  IF inv."status" = 'DRAFT' AND inv."issuedAt" IS NULL THEN RAISE EXCEPTION 'Invoice % is not issued yet: change it instead of crediting it', inv."invoiceNumber"; END IF;
  IF inv."creditedAmount" + NEW."amount" > inv."total" THEN
    RAISE EXCEPTION 'Credits on invoice % would be % - more than its total %', inv."invoiceNumber", inv."creditedAmount" + NEW."amount", inv."total";
  END IF;
  UPDATE "invoices" SET "creditedAmount" = inv."creditedAmount" + NEW."amount", "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = NEW."invoiceId";
  RETURN NEW;
END;
$$;

-- =============================================================================================================================
-- 3. Change requests: priced terms frozen once approvals start; status only moves forward; never deleted.
-- =============================================================================================================================
CREATE FUNCTION change_request_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'A change request is never deleted: withdraw it instead'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'REQUESTED' THEN RAISE EXCEPTION 'A change request starts as requested'; END IF;
    RETURN NEW;
  END IF;
  IF (NEW."number", NEW."weddingId", NEW."quotationId", NEW."requestedByClient", NEW."requestedById", NEW."createdAt")
     IS DISTINCT FROM (OLD."number", OLD."weddingId", OLD."quotationId", OLD."requestedByClient", OLD."requestedById", OLD."createdAt") THEN
    RAISE EXCEPTION 'Change request %: who asked, for which wedding and agreement never changes', OLD."number";
  END IF;
  IF OLD."status" IN ('INVOICED', 'REJECTED', 'WITHDRAWN') THEN
    RAISE EXCEPTION 'Change request % is closed', OLD."number";
  END IF;
  IF OLD."status" = 'AWAITING_APPROVALS' THEN
    IF (NEW."weddingEventId", NEW."type", NEW."title", NEW."description", NEW."agreementLine", NEW."lines", NEW."subtotal", NEW."gstAmount", NEW."total",
        NEW."affectsVenue", NEW."needsShaadiShopping", NEW."needsVenue", NEW."needsClient", NEW."pricedById", NEW."pricedAt")
       IS DISTINCT FROM
       (OLD."weddingEventId", OLD."type", OLD."title", OLD."description", OLD."agreementLine", OLD."lines", OLD."subtotal", OLD."gstAmount", OLD."total",
        OLD."affectsVenue", OLD."needsShaadiShopping", OLD."needsVenue", OLD."needsClient", OLD."pricedById", OLD."pricedAt") THEN
      RAISE EXCEPTION 'Change request % is with the parties for approval: its terms cannot change - withdraw it and raise a new one', OLD."number";
    END IF;
    IF NEW."status" NOT IN ('AWAITING_APPROVALS', 'INVOICED', 'REJECTED', 'WITHDRAWN') THEN
      RAISE EXCEPTION 'Change request % cannot go back', OLD."number";
    END IF;
    IF NEW."status" = 'INVOICED' AND NOT EXISTS (SELECT 1 FROM "invoices" i WHERE i."changeRequestId" = OLD."id") THEN
      RAISE EXCEPTION 'Change request % has no additional invoice yet', OLD."number";
    END IF;
  END IF;
  IF OLD."status" = 'REQUESTED' THEN
    IF NEW."status" = 'INVOICED' THEN RAISE EXCEPTION 'Change request % is not approved', OLD."number"; END IF;
    IF NEW."status" = 'AWAITING_APPROVALS' AND (NEW."total" IS NULL OR NEW."lines" IS NULL OR NEW."pricedAt" IS NULL OR NOT NEW."needsClient") THEN
      RAISE EXCEPTION 'Change request % needs its price and the client''s approval before it goes out', OLD."number";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER change_request_rules BEFORE INSERT OR UPDATE OR DELETE ON "change_requests" FOR EACH ROW EXECUTE FUNCTION change_request_rules();

-- One decision per required party, append-only; never for a party the request does not need; the client decides last.
CREATE FUNCTION change_request_approval_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cr RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'An approval is permanent: % refused', TG_OP; END IF;
  SELECT * INTO cr FROM "change_requests" WHERE "id" = NEW."changeRequestId" FOR UPDATE;
  IF cr."status" <> 'AWAITING_APPROVALS' THEN RAISE EXCEPTION 'Change request % is not waiting for approvals', cr."number"; END IF;
  IF (NEW."party" = 'SHAADI_SHOPPING' AND NOT cr."needsShaadiShopping") OR (NEW."party" = 'VENUE' AND NOT cr."needsVenue") OR (NEW."party" = 'CLIENT' AND NOT cr."needsClient") THEN
    RAISE EXCEPTION 'Change request % does not need this party''s approval', cr."number";
  END IF;
  IF NEW."party" = 'CLIENT' AND NEW."decision" = 'APPROVED' AND (
       (cr."needsShaadiShopping" AND NOT EXISTS (SELECT 1 FROM "change_request_approvals" a WHERE a."changeRequestId" = cr."id" AND a."party" = 'SHAADI_SHOPPING' AND a."decision" = 'APPROVED'))
    OR (cr."needsVenue" AND NOT EXISTS (SELECT 1 FROM "change_request_approvals" a WHERE a."changeRequestId" = cr."id" AND a."party" = 'VENUE' AND a."decision" = 'APPROVED'))) THEN
    RAISE EXCEPTION 'Change request %: Shaadi Shopping and the venue confirm before the client approves', cr."number";
  END IF;
  IF NEW."channel" <> 'IN_APP' AND (NEW."givenBy" IS NULL OR length(btrim(NEW."givenBy")) < 2) THEN
    RAISE EXCEPTION 'Say who gave this approval';
  END IF;
  -- Who pressed the button, in what role, is always kept. The client's own approval in My Wedding (COUPLE, in the app) can never be
  -- confused with one staff recorded for them (a staff role, with how and who).
  IF NEW."recordedByRole" IS NULL OR btrim(NEW."recordedByRole") = '' THEN
    RAISE EXCEPTION 'Say who recorded this decision, in what role';
  END IF;
  IF (NEW."recordedByRole" = 'COUPLE') IS DISTINCT FROM (NEW."party" = 'CLIENT' AND NEW."channel" = 'IN_APP') THEN
    RAISE EXCEPTION 'Change request %: only the couple approve in the app; a decision staff record for the client says how it was given', cr."number";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER change_request_approval_rules BEFORE INSERT OR UPDATE OR DELETE ON "change_request_approvals" FOR EACH ROW EXECUTE FUNCTION change_request_approval_rules();
CREATE TRIGGER change_request_approval_no_truncate BEFORE TRUNCATE ON "change_request_approvals" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();

-- "TRUNCATE invoices CASCADE" would take payments and credit notes with it: refused on every money table, as on finance_events.
CREATE TRIGGER invoices_no_truncate BEFORE TRUNCATE ON "invoices" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();
CREATE TRIGGER invoice_items_no_truncate BEFORE TRUNCATE ON "invoice_items" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();
CREATE TRIGGER payments_no_truncate BEFORE TRUNCATE ON "payments" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();
CREATE TRIGGER payment_links_no_truncate BEFORE TRUNCATE ON "payment_links" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();
CREATE TRIGGER credit_notes_no_truncate BEFORE TRUNCATE ON "credit_notes" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();
CREATE TRIGGER change_requests_no_truncate BEFORE TRUNCATE ON "change_requests" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();

-- Every change on the new tables lands in the finance audit log, like every other money table.
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "invoice_cancellations" FOR EACH ROW EXECUTE FUNCTION finance_audit();
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "change_requests" FOR EACH ROW EXECUTE FUNCTION finance_audit();
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "change_request_approvals" FOR EACH ROW EXECUTE FUNCTION finance_audit();

COMMIT;
