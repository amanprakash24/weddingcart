-- Vendor registration plan, PR 4 (8 Dec 2026): pricing and packages for every category a listing offers.
-- Only adds: new enum values, new optional columns. No listing's price or wording changes.

ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_EVENT';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_DAY';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_SHIFT';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_ROOM_NIGHT';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_PERSON';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_HAND';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_HOUR';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_VEHICLE_DAY';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_TRIP';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_KM';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_SETUP';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_SERVICE';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_PIECE';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'PER_GUARD_SHIFT';
ALTER TYPE "VendorPriceUnit" ADD VALUE IF NOT EXISTS 'COMPLIMENTARY';

CREATE TYPE "PriceType" AS ENUM ('FIXED', 'STARTING_FROM', 'RANGE', 'ON_QUOTE');

ALTER TABLE "vendor_applications" ADD COLUMN "categoryBlocks" JSONB;

ALTER TABLE "vendor_categories"
  ADD COLUMN "priceType" "PriceType",
  ADD COLUMN "priceUnit" "VendorPriceUnit",
  ADD COLUMN "priceFrom" INTEGER,
  ADD COLUMN "priceTo" INTEGER,
  ADD COLUMN "included" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "notIncluded" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "extraCharges" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "customQuotes" BOOLEAN NOT NULL DEFAULT false;

-- Prices are 0 or more, a range's top is at least its start, and a number always has its unit (a quotation has neither).
ALTER TABLE "vendor_categories" ADD CONSTRAINT "vendor_categories_price_not_negative" CHECK ("priceFrom" IS NULL OR "priceFrom" >= 0);
ALTER TABLE "vendor_categories" ADD CONSTRAINT "vendor_categories_price_range" CHECK ("priceTo" IS NULL OR ("priceFrom" IS NOT NULL AND "priceTo" >= "priceFrom"));
ALTER TABLE "vendor_categories" ADD CONSTRAINT "vendor_categories_price_has_unit" CHECK ("priceFrom" IS NULL OR "priceUnit" IS NOT NULL);
ALTER TABLE "vendor_categories" ADD CONSTRAINT "vendor_categories_quote_has_no_price" CHECK ("priceType" IS DISTINCT FROM 'ON_QUOTE' OR ("priceFrom" IS NULL AND "priceTo" IS NULL));

ALTER TABLE "vendor_packages"
  ADD COLUMN "vendorCategoryId" TEXT,
  ADD COLUMN "unit" "VendorPriceUnit",
  ADD COLUMN "notIncluded" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "extraCharges" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "conditions" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "validUntil" TIMESTAMP(3);

ALTER TABLE "vendor_packages" ADD CONSTRAINT "vendor_packages_vendorCategoryId_fkey"
  FOREIGN KEY ("vendorCategoryId") REFERENCES "vendor_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "vendor_packages_vendorCategoryId_idx" ON "vendor_packages"("vendorCategoryId");

-- Existing packages: the listing's main category; the unit from the per-plate flag (per plate, else package).
UPDATE "vendor_packages" p
   SET "vendorCategoryId" = vc."id",
       "unit" = CASE WHEN p."isPerPlate" THEN 'PER_PLATE'::"VendorPriceUnit" ELSE 'PACKAGE'::"VendorPriceUnit" END
  FROM "vendor_categories" vc
 WHERE vc."vendorId" = p."vendorId" AND vc."isPrimary";
