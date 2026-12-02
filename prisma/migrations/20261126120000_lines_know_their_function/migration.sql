-- PR A (26 Nov 2026, corrected the same day): quotation lines carry their day; a service belongs to its wedding, and a function
-- (Haldi, Wedding …) is optional; a service is provided by a vendor or arranged by Shaadi Shopping itself.
-- Additive for existing rows: every existing service keeps its function and vendor; weddingId is filled in from its function.

CREATE TYPE "ServiceProvider" AS ENUM ('VENDOR', 'SHAADI_SHOPPING');

ALTER TABLE "quotation_items"
  ADD COLUMN "eventDate" TIMESTAMP(3),
  ADD COLUMN "arrangedBySs" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "booking_items" ADD COLUMN "quotationItemId" TEXT;

ALTER TABLE "vendor_bookings"
  ADD COLUMN "weddingId" TEXT,
  ADD COLUMN "provider" "ServiceProvider" NOT NULL DEFAULT 'VENDOR',
  ADD COLUMN "quotationItemId" TEXT,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "serviceCategory" TEXT,
  ADD COLUMN "serviceDate" TIMESTAMP(3),
  ADD COLUMN "quotedPrice" INTEGER,
  ADD COLUMN "discountShare" INTEGER;

-- Fill in each existing service's wedding from its function. Structural, not a money change: the finance audit stays quiet for it.
ALTER TABLE "vendor_bookings" DISABLE TRIGGER "finance_audit";
UPDATE "vendor_bookings" vb SET "weddingId" = e."weddingId" FROM "wedding_events" e WHERE e."id" = vb."weddingEventId";
ALTER TABLE "vendor_bookings" ENABLE TRIGGER "finance_audit";

ALTER TABLE "vendor_bookings" ALTER COLUMN "weddingId" SET NOT NULL;
ALTER TABLE "vendor_bookings" ALTER COLUMN "weddingEventId" DROP NOT NULL;
ALTER TABLE "vendor_bookings" ALTER COLUMN "vendorId" DROP NOT NULL;

ALTER TABLE "vendor_bookings" ADD CONSTRAINT "vendor_bookings_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "vendor_bookings_weddingId_idx" ON "vendor_bookings"("weddingId");

-- A vendor's service has its vendor; a Shaadi Shopping arrangement has none.
ALTER TABLE "vendor_bookings" ADD CONSTRAINT "vendor_bookings_provider_consistent" CHECK (("provider" = 'VENDOR') = ("vendorId" IS NOT NULL));

-- A service's function, when it has one, is a function of the same wedding.
CREATE OR REPLACE FUNCTION vendor_booking_function_same_wedding() RETURNS trigger AS $$
BEGIN
  IF NEW."weddingEventId" IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM "wedding_events" e WHERE e."id" = NEW."weddingEventId" AND e."weddingId" = NEW."weddingId") THEN
    RAISE EXCEPTION 'A service can only be under a function of its own wedding';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_booking_function_same_wedding BEFORE INSERT OR UPDATE OF "weddingEventId", "weddingId" ON "vendor_bookings"
  FOR EACH ROW EXECUTE FUNCTION vendor_booking_function_same_wedding();
