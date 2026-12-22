-- Vendor invoices (22 Dec 2026, decisions of the same day). When a vendor accepts a booking at the agreed amount, the app makes THE
-- VENDOR'S invoice to whoever booked them (Shaadi Shopping or a venue), from the vendor's own profile: name, logo, address, GSTIN.
-- GST is added ON TOP of the agreed amount at the rate the vendor set once in their profile; no GSTIN = a bill without GST. Payments
-- are recorded in parts against it (vendor_payments, as before). Additive: one column, one table, rules. No existing row changes.

-- The vendor's GST rate, set once in their profile (0–28 %). Null = not set: a vendor with a GSTIN gets no invoice until it is.
ALTER TABLE "businesses" ADD COLUMN "gstRate" INTEGER;
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_gst_rate" CHECK ("gstRate" IS NULL OR ("gstRate" >= 0 AND "gstRate" <= 28));

CREATE TYPE "VendorInvoiceStatus" AS ENUM ('ISSUED', 'CANCELLED');

CREATE TABLE "vendor_invoices" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "vendorBookingId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "issuerBusinessId" TEXT NOT NULL,   -- the vendor's own business: the invoice is theirs
    "billedToBusinessId" TEXT NOT NULL, -- who booked and pays: Shaadi Shopping or the venue
    "gstRate" INTEGER NOT NULL,         -- 0 = no GST (no GSTIN)
    "issuer" JSONB NOT NULL,            -- the vendor's letterhead as it was: name, address, phone, email, logo, GSTIN
    "billedTo" JSONB NOT NULL,          -- the payer as it was: name, address, GSTIN
    "status" "VendorInvoiceStatus" NOT NULL DEFAULT 'ISSUED',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "vendor_invoices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vendor_invoices_gst_rate" CHECK ("gstRate" >= 0 AND "gstRate" <= 28)
);
CREATE UNIQUE INDEX "vendor_invoices_number_key" ON "vendor_invoices"("number");
CREATE UNIQUE INDEX "vendor_invoices_vendorBookingId_key" ON "vendor_invoices"("vendorBookingId");
CREATE INDEX "vendor_invoices_vendorId_idx" ON "vendor_invoices"("vendorId");
ALTER TABLE "vendor_invoices" ADD CONSTRAINT "vendor_invoices_vendorBookingId_fkey" FOREIGN KEY ("vendorBookingId") REFERENCES "vendor_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendor_invoices" ADD CONSTRAINT "vendor_invoices_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "vendor_work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendor_invoices" ADD CONSTRAINT "vendor_invoices_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Frozen like a work order: only cancelled (with who and why), never changed; a cancelled one never changes again.
CREATE FUNCTION vendor_invoice_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."number" IS DISTINCT FROM OLD."number" OR NEW."vendorBookingId" IS DISTINCT FROM OLD."vendorBookingId"
     OR NEW."workOrderId" IS DISTINCT FROM OLD."workOrderId" OR NEW."vendorId" IS DISTINCT FROM OLD."vendorId"
     OR NEW."issuerBusinessId" IS DISTINCT FROM OLD."issuerBusinessId" OR NEW."billedToBusinessId" IS DISTINCT FROM OLD."billedToBusinessId"
     OR NEW."gstRate" IS DISTINCT FROM OLD."gstRate" OR NEW."issuer" IS DISTINCT FROM OLD."issuer"
     OR NEW."billedTo" IS DISTINCT FROM OLD."billedTo" OR NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt" THEN
    RAISE EXCEPTION 'An issued vendor invoice cannot be changed (%): cancel it instead', OLD."number";
  END IF;
  IF OLD."status" = 'CANCELLED' THEN
    RAISE EXCEPTION 'Vendor invoice % is cancelled and cannot change', OLD."number";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER vendor_invoice_frozen BEFORE UPDATE ON "vendor_invoices" FOR EACH ROW EXECUTE FUNCTION vendor_invoice_frozen();
CREATE TRIGGER finance_audit AFTER INSERT OR UPDATE OR DELETE ON "vendor_invoices" FOR EACH ROW EXECUTE FUNCTION finance_audit();

-- What the vendor is owed in all for one job: the work order's amount with its adjustments, plus GST at its live invoice's rate.
CREATE FUNCTION vendor_job_total(vb_id TEXT, payable INTEGER) RETURNS INTEGER LANGUAGE sql STABLE AS $$
  SELECT payable + coalesce((SELECT round(payable * i."gstRate" / 100.0)::INTEGER FROM "vendor_invoices" i WHERE i."vendorBookingId" = vb_id AND i."status" = 'ISSUED'), 0);
$$;

-- An adjustment (a Deduction or an Extra) still never takes the vendor below what was already paid — now counting the GST on top.
CREATE OR REPLACE FUNCTION work_order_adjustment_floor() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  wo RECORD;
  payable_after INTEGER;
  paid INTEGER;
BEGIN
  SELECT * INTO wo FROM "vendor_work_orders" WHERE "id" = NEW."workOrderId";
  IF wo."status" <> 'ISSUED' THEN
    RAISE EXCEPTION 'Work order % is cancelled: it cannot be adjusted', wo."number";
  END IF;
  SELECT wo."vendorPayable" + coalesce(sum(a."payableDelta"), 0) + NEW."payableDelta" INTO payable_after
    FROM "work_order_adjustments" a WHERE a."workOrderId" = NEW."workOrderId";
  payable_after := vendor_job_total(wo."vendorBookingId", payable_after);
  SELECT coalesce((SELECT sum(p."amount") FROM "vendor_payments" p WHERE p."vendorBookingId" = wo."vendorBookingId" AND p."voidedAt" IS NULL), 0)
       + coalesce((SELECT sum(o."netAmount") FROM "payouts" o WHERE o."vendorBookingId" = wo."vendorBookingId" AND o."status" = 'PAID'), 0)
    INTO paid;
  IF payable_after < paid THEN
    RAISE EXCEPTION 'This adjustment would take the vendor amount (%) below what was already paid (%)', payable_after, paid;
  END IF;
  RETURN NEW;
END;
$$;

-- The finance log files a vendor invoice under its event's business, like the other vendor money (migration 20261222100000).
CREATE OR REPLACE FUNCTION finance_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb;
  n jsonb;
  ch text[] := ARRAY[]::text[];
  biz text;
  r jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD) - 'updatedAt'; END IF;
  IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW) - 'updatedAt'; END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(array_agg(k ORDER BY k COLLATE "C"), ARRAY[]::text[]) INTO ch FROM jsonb_object_keys(n) AS k WHERE n -> k IS DISTINCT FROM o -> k;
    IF cardinality(ch) = 0 THEN RETURN NULL; END IF; -- only updatedAt moved: nothing to record
  END IF;
  r := coalesce(n, o);
  biz := r ->> 'businessId';
  IF biz IS NULL THEN
    IF TG_TABLE_NAME = 'vendor_bookings' THEN
      SELECT w."businessId" INTO biz FROM "weddings" w WHERE w."id" = r ->> 'weddingId';
    ELSIF TG_TABLE_NAME IN ('vendor_payments', 'vendor_work_orders', 'payouts', 'vendor_invoices') THEN
      SELECT w."businessId" INTO biz FROM "vendor_bookings" vb JOIN "weddings" w ON w."id" = vb."weddingId" WHERE vb."id" = r ->> 'vendorBookingId';
    ELSIF TG_TABLE_NAME = 'work_order_adjustments' THEN
      SELECT w."businessId" INTO biz FROM "vendor_work_orders" wo JOIN "vendor_bookings" vb ON vb."id" = wo."vendorBookingId" JOIN "weddings" w ON w."id" = vb."weddingId" WHERE wo."id" = r ->> 'workOrderId';
    END IF;
  END IF;
  INSERT INTO "finance_events" ("tableName", "rowId", "action", "actorId", "reason", "businessId", "changed", "before", "after")
  VALUES (TG_TABLE_NAME, r ->> 'id', TG_OP, nullif(current_setting('app.actor_id', true), ''), nullif(current_setting('app.finance_reason', true), ''), biz, ch, o, n);
  RETURN NULL;
END;
$$;
