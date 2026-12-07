-- Rollback for 20261206120000_invoice_lifecycle (PR #288). Restores the schema to exactly what it was before, EXCEPT the two enum
-- values InvoiceKind.ADDITIONAL and ApprovalSubjectType.CHANGE_REQUEST (PostgreSQL cannot drop enum values; unused, they are harmless).
-- Refuses to run if anything was recorded with the new feature: it never deletes a financial record.
-- NOT a Prisma migration: run by hand only if this migration must be undone (tested 6 Dec 2026 on a local copy of live data:
-- schema and every row back to exactly as before, apart from the two enum values). Afterwards redeploy the previous app version.
-- The file is UTF-8 (one function below has an em dash in its message): say so, or psql on Windows reads it as WIN1252.
SET client_encoding = 'UTF8';
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "change_requests") OR EXISTS (SELECT 1 FROM "invoice_cancellations")
     OR EXISTS (SELECT 1 FROM "invoices" WHERE "changeRequestId" IS NOT NULL OR "kind" = 'ADDITIONAL') THEN
    RAISE EXCEPTION 'Rollback refused: extras, cancellations or additional invoices exist - they are financial records';
  END IF;
END $$;
DROP TRIGGER invoices_no_truncate ON "invoices"; DROP TRIGGER invoice_items_no_truncate ON "invoice_items";
DROP TRIGGER payments_no_truncate ON "payments"; DROP TRIGGER payment_links_no_truncate ON "payment_links";
DROP TRIGGER credit_notes_no_truncate ON "credit_notes"; DROP TRIGGER change_requests_no_truncate ON "change_requests";
DROP TRIGGER finance_audit ON "change_request_approvals";
DROP TRIGGER finance_audit ON "change_requests";
DROP TRIGGER finance_audit ON "invoice_cancellations";
DROP TRIGGER change_request_approval_no_truncate ON "change_request_approvals";
DROP TRIGGER change_request_approval_rules ON "change_request_approvals";
DROP TRIGGER change_request_rules ON "change_requests";
DROP TRIGGER invoice_cancellation_no_truncate ON "invoice_cancellations";
DROP TRIGGER invoice_cancellation_rules ON "invoice_cancellations";
DROP TRIGGER invoice_items_rules ON "invoice_items";
DROP TRIGGER invoice_lifecycle_rules ON "invoices";
DROP FUNCTION change_request_approval_rules(); DROP FUNCTION change_request_rules(); DROP FUNCTION invoice_cancellation_rules();
DROP FUNCTION invoice_items_rules(); DROP FUNCTION invoice_lifecycle_rules(); DROP FUNCTION money_table_no_truncate();
CREATE OR REPLACE FUNCTION credit_note_rules() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE
  inv RECORD;
BEGIN
  SELECT * INTO inv FROM "invoices" WHERE "id" = NEW."invoiceId" FOR UPDATE;
  IF inv."weddingId" IS NULL THEN RAISE EXCEPTION 'Credit notes are only for a wedding''s invoices'; END IF;
  IF inv."voidedAt" IS NOT NULL THEN RAISE EXCEPTION 'Invoice % is cancelled: it cannot be credited', inv."invoiceNumber"; END IF;
  IF inv."status" = 'DRAFT' AND inv."issuedAt" IS NULL THEN RAISE EXCEPTION 'Invoice % is not issued yet: change it instead of crediting it', inv."invoiceNumber"; END IF;
  IF inv."creditedAmount" + NEW."amount" > inv."total" THEN
    RAISE EXCEPTION 'Credits on invoice % would be % — more than its total %', inv."invoiceNumber", inv."creditedAmount" + NEW."amount", inv."total";
  END IF;
  UPDATE "invoices" SET "creditedAmount" = inv."creditedAmount" + NEW."amount", "updatedAt" = CURRENT_TIMESTAMP WHERE "id" = NEW."invoiceId";
  RETURN NEW;
END;
$f$;
CREATE OR REPLACE FUNCTION payment_not_on_void_invoice() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF NEW."invoiceId" IS NOT NULL AND EXISTS (SELECT 1 FROM "invoices" i WHERE i."id" = NEW."invoiceId" AND i."voidedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'This invoice is cancelled: it cannot take a payment';
  END IF;
  RETURN NEW;
END;
$f$;
DROP FUNCTION invoice_is_cancelled(text); DROP FUNCTION invoice_is_final("invoices"); DROP FUNCTION invoice_is_generated("invoices");
ALTER TABLE "invoices" DROP CONSTRAINT "invoices_changeRequestId_fkey";
DROP INDEX "invoices_changeRequestId_key";
ALTER TABLE "invoices" DROP COLUMN "changeRequestId";
DROP TABLE "change_request_approvals"; DROP TABLE "change_requests"; DROP TABLE "invoice_cancellations";
DROP TYPE "ChangeRequestChannel"; DROP TYPE "ChangeRequestDecision"; DROP TYPE "ChangeRequestParty"; DROP TYPE "ChangeRequestStatus"; DROP TYPE "ChangeRequestType";
-- Foreign keys back to what they were (CASCADE). Note: this re-opens "deleting an invoice deletes its payments".
ALTER TABLE "payments" DROP CONSTRAINT "payments_invoiceId_fkey";
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment_links" DROP CONSTRAINT "payment_links_invoiceId_fkey";
ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "credit_notes" DROP CONSTRAINT "credit_notes_invoiceId_fkey";
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206120000_invoice_lifecycle';
COMMIT;
