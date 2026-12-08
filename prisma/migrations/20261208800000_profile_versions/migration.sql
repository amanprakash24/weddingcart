-- Vendor registration plan, PR 8 (8 Dec 2026): vendor edits after approval, through approved profile versions. Only adds.
--
-- 1. An update request is a vendor_applications row of kind UPDATE, linked to the listing it would change, holding only the proposed
--    changes and the version it was based on. It never writes to the listing until a team member approves it.
-- 2. vendor_profile_versions: every approved public state of a listing, append-only. vendors.profileVersion points at the current one.
-- 3. vendor_profile_snapshot(): the ONE definition of "the public profile" — used here for version 1 and by the app for every later
--    version, so a version always has the same shape. Bookings, enquiries, quotations, invoices and work orders are not part of it
--    and are never touched by a version.

-- A vendor hides a package from the public page at once (approved plan: "Hide a package" is immediate). Hidden packages
-- stay with the listing (the vendor's own quotation tools still offer them) and can be shown again. Rollback: drop the column.
ALTER TABLE "vendor_packages" ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "vendor_applications"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'NEW',
  ADD COLUMN "listingId" TEXT,
  ADD COLUMN "baseVersion" INTEGER,
  ADD COLUMN "proposed" JSONB;
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_kind_check" CHECK ("kind" IN ('NEW', 'UPDATE'));
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_update_has_listing" CHECK ("kind" = 'NEW' OR ("listingId" IS NOT NULL AND "proposed" IS NOT NULL));
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "vendor_applications_listingId_idx" ON "vendor_applications"("listingId");

ALTER TABLE "vendors" ADD COLUMN "profileVersion" INTEGER;

CREATE TABLE "vendor_profile_versions" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "vendorId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "sourceApplicationId" TEXT,
  "approvedById" TEXT,
  "approvedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  CONSTRAINT "vendor_profile_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vendor_profile_versions_version_check" CHECK ("version" >= 1)
);
CREATE UNIQUE INDEX "vendor_profile_versions_vendorId_version_key" ON "vendor_profile_versions"("vendorId", "version");
ALTER TABLE "vendor_profile_versions" ADD CONSTRAINT "vendor_profile_versions_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Append-only: a version is never changed; rows go only together with their listing.
CREATE OR REPLACE FUNCTION vendor_profile_versions_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "vendors" WHERE "id" = OLD."vendorId") THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Profile versions cannot be changed or deleted';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "vendor_profile_versions_append_only"
BEFORE UPDATE OR DELETE ON "vendor_profile_versions"
FOR EACH ROW EXECUTE FUNCTION vendor_profile_versions_append_only();

-- The public profile of one listing, as JSON. Never the owner's contact details, terms, internal hall names or any business data.
CREATE OR REPLACE FUNCTION vendor_profile_snapshot(vid TEXT) RETURNS JSONB AS $$
  SELECT jsonb_build_object(
    'vendor', (SELECT jsonb_build_object(
      'name', v."name", 'city', v."city", 'address', v."address", 'area', v."area", 'description', v."description",
      'features', to_jsonb(v."features"), 'image', v."image", 'images', to_jsonb(v."images"), 'virtualTourVideo', v."virtualTourVideo",
      'priceMin', v."priceMin", 'priceMax', v."priceMax", 'priceUnit', v."priceUnit", 'guestCapacity', v."guestCapacity", 'venueType', v."venueType",
      'propertyType', v."propertyType", 'facilities', to_jsonb(v."facilities"), 'parkingCars', v."parkingCars", 'powerBackup', v."powerBackup",
      'alcoholAllowed', v."alcoholAllowed", 'outsideCaterers', v."outsideCaterers", 'outsideDecorators', v."outsideDecorators",
      'sameDayWeddings', v."sameDayWeddings", 'sameDayShifts', to_jsonb(v."sameDayShifts"), 'concurrentSpaces', to_jsonb(v."concurrentSpaces"),
      'combinableSpaces', to_jsonb(v."combinableSpaces"), 'venueRestrictions', v."venueRestrictions"
    ) FROM "vendors" v WHERE v."id" = vid),
    'categories', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'categoryId', c."categoryId", 'isPrimary', c."isPrimary", 'position', c."position", 'priceType', c."priceType", 'priceUnit', c."priceUnit",
      'priceFrom', c."priceFrom", 'priceTo', c."priceTo", 'included', to_jsonb(c."included"), 'notIncluded', to_jsonb(c."notIncluded"),
      'extraCharges', to_jsonb(c."extraCharges"), 'customQuotes', c."customQuotes", 'answers', c."answers"
    ) ORDER BY c."isPrimary" DESC, c."position", c."categoryId") FROM "vendor_categories" c WHERE c."vendorId" = vid), '[]'::jsonb),
    'packages', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', p."id", 'categoryId', vc."categoryId", 'name', p."name", 'description', p."description", 'price', p."price", 'unit', p."unit",
      'isPerPlate', p."isPerPlate", 'features', to_jsonb(p."features"), 'notIncluded', to_jsonb(p."notIncluded"), 'extraCharges', to_jsonb(p."extraCharges"),
      'conditions', p."conditions", 'image', p."image", 'isPopular', p."isPopular", 'hidden', p."hidden"
    ) ORDER BY p."price", p."id") FROM "vendor_packages" p LEFT JOIN "vendor_categories" vc ON vc."id" = p."vendorCategoryId" WHERE p."vendorId" = vid), '[]'::jsonb),
    'spaces', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', s."id", 'publicName', s."publicName", 'showPublicly', s."showPublicly", 'spaceKind', s."spaceKind", 'indoor', s."indoor",
      'seatedCapacity', s."seatedCapacity", 'floatingCapacity', s."floatingCapacity", 'areaSqft', s."areaSqft", 'airConditioned', s."airConditioned",
      'amenities', to_jsonb(s."amenities"), 'suitsFunctions', to_jsonb(s."suitsFunctions"), 'photos', to_jsonb(s."photos"),
      'priceType', s."priceType", 'priceUnit', s."priceUnit", 'priceFrom', s."priceFrom", 'priceTo', s."priceTo"
    ) ORDER BY s."sortOrder", s."id") FROM "venue_spaces" s JOIN "businesses" b ON b."id" = s."businessId" WHERE b."vendorId" = vid), '[]'::jsonb),
    'rooms', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'name', r."name", 'count', r."count", 'guestsPerRoom', r."guestsPerRoom", 'airConditioned', r."airConditioned", 'pricePerNight', r."pricePerNight",
      'audience', r."audience", 'complimentary', r."complimentary", 'complimentaryCount', r."complimentaryCount",
      'complimentaryCondition', r."complimentaryCondition", 'sortOrder', r."sortOrder", 'active', r."active"
    ) ORDER BY r."sortOrder", r."name") FROM "venue_room_types" r JOIN "businesses" b ON b."id" = r."businessId" WHERE b."vendorId" = vid), '[]'::jsonb)
  );
$$ LANGUAGE sql STABLE;

-- Version 1 for every listing: what it shows today. No person is claimed.
INSERT INTO "vendor_profile_versions" ("vendorId", "version", "snapshot", "reason")
SELECT v."id", 1, vendor_profile_snapshot(v."id"), 'Version 1: the listing as it was when versions began'
FROM "vendors" v;
UPDATE "vendors" SET "profileVersion" = 1;
