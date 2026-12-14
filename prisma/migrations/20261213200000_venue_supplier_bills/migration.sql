-- Venue OS money-out, step 2 (13 Dec 2026): supplier bills (what a business owes its suppliers) and the payments against them.
-- Additive: two new tables, guards and audit triggers on them. No existing row or table changes.
--
-- Rules the database keeps, whatever code path writes:
--   * a bill is never deleted; it is cancelled with a reason, only while nothing is paid on it, and a cancelled bill is final;
--   * a bill's total never drops below what has been paid on it, and its supplier and booking are of the same business;
--   * a payment is never deleted, its amount, bill and business never change, and a reversed payment is final;
--   * a payment cannot be made on a cancelled bill or take the bill above its total;
--   * supplier_bills."paidAmount" is always the total of the bill's live payments (kept here; any other value is refused).
-- Every change to either table is written to finance_events.

-- CreateTable
CREATE TABLE "supplier_bills" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "billNumber" TEXT,
    "billDate" DATE NOT NULL,
    "dueDate" DATE,
    "amount" INTEGER NOT NULL,
    "gstAmount" INTEGER,
    "category" "ExpenseCategory" NOT NULL,
    "note" TEXT,
    "weddingId" TEXT,
    "paidAmount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "businessId" TEXT NOT NULL DEFAULT 'shaadi-shopping',

    CONSTRAINT "supplier_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_payments" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversalReason" TEXT,
    "businessId" TEXT NOT NULL DEFAULT 'shaadi-shopping',

    CONSTRAINT "bill_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_bills_businessId_idx" ON "supplier_bills"("businessId");

-- CreateIndex
CREATE INDEX "supplier_bills_businessId_dueDate_idx" ON "supplier_bills"("businessId", "dueDate");

-- CreateIndex
CREATE INDEX "supplier_bills_supplierId_idx" ON "supplier_bills"("supplierId");

-- CreateIndex
CREATE INDEX "supplier_bills_weddingId_idx" ON "supplier_bills"("weddingId");

-- CreateIndex
CREATE INDEX "bill_payments_businessId_idx" ON "bill_payments"("businessId");

-- CreateIndex
CREATE INDEX "bill_payments_businessId_date_idx" ON "bill_payments"("businessId", "date");

-- CreateIndex
CREATE INDEX "bill_payments_billId_idx" ON "bill_payments"("billId");

-- AddForeignKey
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_billId_fkey" FOREIGN KEY ("billId") REFERENCES "supplier_bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_gst_within_total" CHECK ("gstAmount" IS NULL OR ("gstAmount" >= 0 AND "gstAmount" <= "amount"));
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_paid_within_total" CHECK ("paidAmount" >= 0 AND "paidAmount" <= "amount");
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_due_after_bill" CHECK ("dueDate" IS NULL OR "dueDate" >= "billDate");
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_cancel_reason" CHECK ("cancelledAt" IS NULL OR length(btrim(coalesce("cancelReason", ''))) > 0);
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_reversal_reason" CHECK ("reversedAt" IS NULL OR length(btrim(coalesce("reversalReason", ''))) > 0);

CREATE FUNCTION supplier_bill_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  live_paid integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A bill cannot be deleted: cancel it with a reason instead';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."cancelledAt" IS NOT NULL THEN
      RAISE EXCEPTION 'This bill was cancelled: it cannot be changed';
    END IF;
    IF NEW."businessId" IS DISTINCT FROM OLD."businessId" THEN
      RAISE EXCEPTION 'A bill cannot move to another business';
    END IF;
    IF NEW."cancelledAt" IS NOT NULL AND OLD."paidAmount" > 0 THEN
      RAISE EXCEPTION 'This bill has payments: reverse them before cancelling it';
    END IF;
    IF NEW."supplierId" IS DISTINCT FROM OLD."supplierId" AND OLD."paidAmount" > 0 THEN
      RAISE EXCEPTION 'This bill has payments: its supplier cannot change';
    END IF;
    IF NEW."paidAmount" IS DISTINCT FROM OLD."paidAmount" THEN
      SELECT coalesce(sum("amount"), 0) INTO live_paid FROM "bill_payments" WHERE "billId" = NEW."id" AND "reversedAt" IS NULL;
      IF NEW."paidAmount" <> live_paid THEN
        RAISE EXCEPTION 'The paid amount is kept from the bill''s payments and cannot be set by hand';
      END IF;
    END IF;
  ELSIF NEW."paidAmount" <> 0 THEN
    RAISE EXCEPTION 'A new bill starts with nothing paid';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "suppliers" WHERE "id" = NEW."supplierId" AND "businessId" = NEW."businessId") THEN
    RAISE EXCEPTION 'The supplier belongs to another business';
  END IF;
  IF NEW."weddingId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "weddings" WHERE "id" = NEW."weddingId" AND "businessId" = NEW."businessId") THEN
    RAISE EXCEPTION 'The booking belongs to another business';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER supplier_bill_guard BEFORE INSERT OR UPDATE OR DELETE ON "supplier_bills" FOR EACH ROW EXECUTE FUNCTION supplier_bill_guard();

CREATE FUNCTION bill_payment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  b record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A payment cannot be deleted: reverse it with a reason instead';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."reversedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'This payment was reversed: it cannot be changed';
    END IF;
    IF NEW."amount" IS DISTINCT FROM OLD."amount" OR NEW."billId" IS DISTINCT FROM OLD."billId" OR NEW."businessId" IS DISTINCT FROM OLD."businessId" THEN
      RAISE EXCEPTION 'A payment''s amount, bill and business cannot change: reverse it and record it again';
    END IF;
    RETURN NEW;
  END IF;
  -- INSERT: one payment on a bill at a time (the row lock), within what is still owed.
  SELECT * INTO b FROM "supplier_bills" WHERE "id" = NEW."billId" FOR UPDATE;
  IF b."businessId" IS DISTINCT FROM NEW."businessId" THEN
    RAISE EXCEPTION 'The bill belongs to another business';
  END IF;
  IF b."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'This bill was cancelled: it cannot be paid';
  END IF;
  IF b."paidAmount" + NEW."amount" > b."amount" THEN
    RAISE EXCEPTION 'This payment (%) is more than is still owed on the bill (%)', NEW."amount", b."amount" - b."paidAmount";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER bill_payment_guard BEFORE INSERT OR UPDATE OR DELETE ON "bill_payments" FOR EACH ROW EXECUTE FUNCTION bill_payment_guard();

-- Keeps the bill's paid total in step with its live payments (a new payment, or a reversal).
CREATE FUNCTION bill_paid_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "supplier_bills"
     SET "paidAmount" = (SELECT coalesce(sum("amount"), 0) FROM "bill_payments" WHERE "billId" = NEW."billId" AND "reversedAt" IS NULL)
   WHERE "id" = NEW."billId";
  RETURN NULL;
END;
$$;

CREATE TRIGGER bill_paid_sync AFTER INSERT OR UPDATE ON "bill_payments" FOR EACH ROW EXECUTE FUNCTION bill_paid_sync();

CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "supplier_bills" FOR EACH ROW EXECUTE FUNCTION finance_audit();
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "bill_payments" FOR EACH ROW EXECUTE FUNCTION finance_audit();
