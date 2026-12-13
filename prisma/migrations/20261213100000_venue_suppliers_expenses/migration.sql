-- Venue OS money-out, step 1 (13 Dec 2026): a business's own suppliers and expenses. Additive: one enum, two new tables, guards and
-- audit triggers on them. No existing row or table changes.
--
-- Both tables are owned records (lib/ownership/owned.ts): the app limits every read and write to the business working in it.
-- An expense is money already spent, so it is never deleted and its amount and business never change; a wrong one is reversed
-- with a reason (reversedAt + reversalReason) and stays on record, and a reversed one cannot be changed again. Every insert,
-- change or delete on either table is written to finance_events by the database (migration 20261125180000_finance_events).

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('FOOD', 'DECORATION', 'STAFF', 'ELECTRICITY', 'CLEANING', 'RENT_MAINTENANCE', 'MARKETING', 'OTHER');

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "supplies" TEXT,
    "gstin" TEXT,
    "notes" TEXT,
    "archivedAt" TIMESTAMP(3),
    "archivedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "businessId" TEXT NOT NULL DEFAULT 'shaadi-shopping',

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_expenses" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "supplierId" TEXT,
    "paidTo" TEXT,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "weddingId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "reversedById" TEXT,
    "reversalReason" TEXT,
    "businessId" TEXT NOT NULL DEFAULT 'shaadi-shopping',

    CONSTRAINT "business_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "suppliers_businessId_idx" ON "suppliers"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_businessId_name_key" ON "suppliers"("businessId", "name");

-- CreateIndex
CREATE INDEX "business_expenses_businessId_idx" ON "business_expenses"("businessId");

-- CreateIndex
CREATE INDEX "business_expenses_businessId_date_idx" ON "business_expenses"("businessId", "date");

-- CreateIndex
CREATE INDEX "business_expenses_weddingId_idx" ON "business_expenses"("weddingId");

-- CreateIndex
CREATE INDEX "business_expenses_supplierId_idx" ON "business_expenses"("supplierId");

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Amounts are whole rupees, more than nothing.
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_amount_positive" CHECK ("amount" > 0);
-- A reversal always says why.
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_reversal_reason" CHECK ("reversedAt" IS NULL OR length(btrim(coalesce("reversalReason", ''))) > 0);

CREATE FUNCTION business_expense_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An expense cannot be deleted: reverse it with a reason instead';
  END IF;
  IF OLD."reversedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'This expense was reversed: it cannot be changed';
  END IF;
  IF NEW."amount" IS DISTINCT FROM OLD."amount" THEN
    RAISE EXCEPTION 'An expense amount cannot be changed: reverse it and record the right amount';
  END IF;
  IF NEW."businessId" IS DISTINCT FROM OLD."businessId" THEN
    RAISE EXCEPTION 'An expense cannot move to another business';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER business_expense_guard BEFORE UPDATE OR DELETE ON "business_expenses" FOR EACH ROW EXECUTE FUNCTION business_expense_guard();

CREATE FUNCTION supplier_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."businessId" IS DISTINCT FROM OLD."businessId" THEN
    RAISE EXCEPTION 'A supplier cannot move to another business';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER supplier_guard BEFORE UPDATE ON "suppliers" FOR EACH ROW EXECUTE FUNCTION supplier_guard();

CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "suppliers" FOR EACH ROW EXECUTE FUNCTION finance_audit();
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "business_expenses" FOR EACH ROW EXECUTE FUNCTION finance_audit();
