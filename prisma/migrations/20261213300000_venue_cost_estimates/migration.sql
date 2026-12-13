-- Venue OS money-out, step 3 (13 Dec 2026): the expected cost of a booking, per category — the "estimated" column of its cost
-- sheet. Additive: one new table, a guard and the audit trigger. No existing row or table changes.
-- A line belongs to the business of its booking (refused otherwise); amounts are whole rupees, 0 or more. Every change is
-- written to finance_events.

-- CreateTable
CREATE TABLE "booking_cost_estimates" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "amount" INTEGER NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "businessId" TEXT NOT NULL DEFAULT 'shaadi-shopping',

    CONSTRAINT "booking_cost_estimates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "booking_cost_estimates_businessId_idx" ON "booking_cost_estimates"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "booking_cost_estimates_weddingId_category_key" ON "booking_cost_estimates"("weddingId", "category");

-- AddForeignKey
ALTER TABLE "booking_cost_estimates" ADD CONSTRAINT "booking_cost_estimates_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_cost_estimates" ADD CONSTRAINT "booking_cost_estimates_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "booking_cost_estimates" ADD CONSTRAINT "booking_cost_estimates_amount_not_negative" CHECK ("amount" >= 0);

CREATE FUNCTION cost_estimate_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "weddings" WHERE "id" = NEW."weddingId" AND "businessId" = NEW."businessId") THEN
    RAISE EXCEPTION 'The booking belongs to another business';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER cost_estimate_guard BEFORE INSERT OR UPDATE ON "booking_cost_estimates" FOR EACH ROW EXECUTE FUNCTION cost_estimate_guard();
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "booking_cost_estimates" FOR EACH ROW EXECUTE FUNCTION finance_audit();
