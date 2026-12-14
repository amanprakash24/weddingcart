-- Vendor registration plan, PR 5a (8 Dec 2026): a venue's property, its halls and lawns described for the public, its room types,
-- and what it says it can run on one day. Only adds. Venue OS reads halls with fixed field lists, so its screens do not change;
-- the calendar, holds, clash checks and proposals never read any of these.

ALTER TABLE "vendors"
  ADD COLUMN "propertyType" TEXT,
  ADD COLUMN "facilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "parkingCars" INTEGER,
  ADD COLUMN "powerBackup" BOOLEAN,
  ADD COLUMN "alcoholAllowed" BOOLEAN,
  ADD COLUMN "outsideCaterers" BOOLEAN,
  ADD COLUMN "outsideDecorators" BOOLEAN,
  ADD COLUMN "sameDayWeddings" TEXT,
  ADD COLUMN "sameDayShifts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "concurrentSpaces" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "combinableSpaces" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "venueRestrictions" TEXT NOT NULL DEFAULT '';
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_parking_not_negative" CHECK ("parkingCars" IS NULL OR "parkingCars" >= 0);

ALTER TABLE "venue_spaces"
  ADD COLUMN "publicName" TEXT,
  ADD COLUMN "showPublicly" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "spaceKind" TEXT,
  ADD COLUMN "indoor" BOOLEAN,
  ADD COLUMN "seatedCapacity" INTEGER,
  ADD COLUMN "floatingCapacity" INTEGER,
  ADD COLUMN "areaSqft" INTEGER,
  ADD COLUMN "airConditioned" BOOLEAN,
  ADD COLUMN "amenities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "suitsFunctions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "photos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "priceType" "PriceType",
  ADD COLUMN "priceUnit" "VendorPriceUnit",
  ADD COLUMN "priceFrom" INTEGER,
  ADD COLUMN "priceTo" INTEGER;
ALTER TABLE "venue_spaces" ADD CONSTRAINT "venue_spaces_numbers_not_negative" CHECK (
  ("seatedCapacity" IS NULL OR "seatedCapacity" >= 0) AND ("floatingCapacity" IS NULL OR "floatingCapacity" >= 0)
  AND ("areaSqft" IS NULL OR "areaSqft" >= 0) AND ("priceFrom" IS NULL OR "priceFrom" >= 0));
ALTER TABLE "venue_spaces" ADD CONSTRAINT "venue_spaces_price_range" CHECK ("priceTo" IS NULL OR ("priceFrom" IS NOT NULL AND "priceTo" >= "priceFrom"));
ALTER TABLE "venue_spaces" ADD CONSTRAINT "venue_spaces_price_has_unit" CHECK ("priceFrom" IS NULL OR "priceUnit" IS NOT NULL);
ALTER TABLE "venue_spaces" ADD CONSTRAINT "venue_spaces_quote_has_no_price" CHECK ("priceType" IS DISTINCT FROM 'ON_QUOTE' OR ("priceFrom" IS NULL AND "priceTo" IS NULL));
-- Shown publicly only under a public name.
ALTER TABLE "venue_spaces" ADD CONSTRAINT "venue_spaces_public_needs_name" CHECK (NOT "showPublicly" OR length(btrim(coalesce("publicName", ''))) > 0);

CREATE TYPE "RoomAudience" AS ENUM ('ANYONE', 'WEDDING_GUESTS', 'BOTH');

CREATE TABLE "venue_room_types" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "count" INTEGER NOT NULL,
  "guestsPerRoom" INTEGER,
  "airConditioned" BOOLEAN,
  "pricePerNight" INTEGER,
  "audience" "RoomAudience" NOT NULL DEFAULT 'ANYONE',
  "complimentary" BOOLEAN NOT NULL DEFAULT false,
  "complimentaryCount" INTEGER,
  "complimentaryCondition" TEXT NOT NULL DEFAULT '',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "venue_room_types_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "venue_room_types_numbers" CHECK ("count" >= 0 AND ("guestsPerRoom" IS NULL OR "guestsPerRoom" >= 0) AND ("pricePerNight" IS NULL OR "pricePerNight" >= 0)
    AND ("complimentaryCount" IS NULL OR ("complimentaryCount" >= 0 AND "complimentaryCount" <= "count")))
);
CREATE UNIQUE INDEX "venue_room_types_businessId_name_key" ON "venue_room_types"("businessId", "name");
ALTER TABLE "venue_room_types" ADD CONSTRAINT "venue_room_types_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
