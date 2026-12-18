-- Who an invoice is billed to (16 Dec 2026; lib/invoice/billTo.ts).
-- A couple may ask for the invoice in another name (a parent, a company) after the quotation is final. The invoice row never changes
-- once it is made (invoice_lifecycle_rules, 20261214100000), so billing details are their own append-only records:
--   invoiceId NULL = the wedding's billing details for every invoice made from then on;
--   invoiceId set  = a correction of that one invoice. Never on an issued tax invoice (GST charged under a GST number): that needs a
--                    credit note and a new invoice.
-- Additive: one new table, its keys and its rules. No existing row is changed. All or nothing.

BEGIN;

CREATE TABLE "invoice_bill_to" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "gstin" TEXT,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "businessId" TEXT NOT NULL DEFAULT 'shaadi-shopping',

    CONSTRAINT "invoice_bill_to_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "invoice_bill_to_weddingId_idx" ON "invoice_bill_to"("weddingId");
CREATE INDEX "invoice_bill_to_invoiceId_idx" ON "invoice_bill_to"("invoiceId");
CREATE INDEX "invoice_bill_to_businessId_idx" ON "invoice_bill_to"("businessId");

ALTER TABLE "invoice_bill_to" ADD CONSTRAINT "invoice_bill_to_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_bill_to" ADD CONSTRAINT "invoice_bill_to_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_bill_to" ADD CONSTRAINT "invoice_bill_to_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Plain checks the app also makes (lib/invoice/billTo.ts), so a record written any other way is just as clean.
ALTER TABLE "invoice_bill_to" ADD CONSTRAINT "invoice_bill_to_name_check" CHECK (length(btrim("name")) BETWEEN 2 AND 120);
ALTER TABLE "invoice_bill_to" ADD CONSTRAINT "invoice_bill_to_gstin_check" CHECK ("gstin" IS NULL OR "gstin" ~ '^[0-9]{2}[A-Z0-9]{13}$');

-- Append-only; an invoice record belongs to the same wedding and business, and never corrects an issued tax invoice.
CREATE FUNCTION invoice_bill_to_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv RECORD;
  w RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Billing details are kept as records: % refused - add a new record instead', TG_OP;
  END IF;
  SELECT "id", "businessId" INTO w FROM "weddings" WHERE "id" = NEW."weddingId";
  IF NOT FOUND THEN RAISE EXCEPTION 'No such wedding'; END IF;
  IF w."businessId" IS DISTINCT FROM NEW."businessId" THEN
    RAISE EXCEPTION 'Billing details belong to the wedding''s own business';
  END IF;
  IF NEW."invoiceId" IS NOT NULL THEN
    SELECT * INTO inv FROM "invoices" WHERE "id" = NEW."invoiceId" FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'No such invoice'; END IF;
    IF inv."weddingId" IS DISTINCT FROM NEW."weddingId" THEN
      RAISE EXCEPTION 'Invoice % is not this wedding''s', inv."invoiceNumber";
    END IF;
    IF inv."gstEnabled" AND inv."gstAmount" > 0 AND inv."sellerGstin" IS NOT NULL AND (inv."status" <> 'DRAFT' OR inv."issuedAt" IS NOT NULL) THEN
      RAISE EXCEPTION 'Invoice % is an issued tax invoice: its buyer cannot change - issue a credit note and a new invoice', inv."invoiceNumber";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invoice_bill_to_rules BEFORE INSERT OR UPDATE OR DELETE ON "invoice_bill_to" FOR EACH ROW EXECUTE FUNCTION invoice_bill_to_rules();
CREATE TRIGGER invoice_bill_to_no_truncate BEFORE TRUNCATE ON "invoice_bill_to" FOR EACH STATEMENT EXECUTE FUNCTION money_table_no_truncate();
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "invoice_bill_to" FOR EACH ROW EXECUTE FUNCTION finance_audit();

COMMIT;
