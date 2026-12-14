-- Registration asks for the full address and the business's own Google Maps link (9 Dec 2026); approval copies both onto the
-- listing, and the venue page's map and "Open in Google Maps" use the link. Additive only: no existing row changes.
-- Rollback: ALTER TABLE "vendor_applications" DROP COLUMN "address", DROP COLUMN "mapLink";
--           ALTER TABLE "vendors" DROP COLUMN "mapLink"; then re-run the vendor_profile_snapshot definition from 20261208800000.
ALTER TABLE "vendor_applications" ADD COLUMN "address" TEXT NOT NULL DEFAULT '';
ALTER TABLE "vendor_applications" ADD COLUMN "mapLink" TEXT NOT NULL DEFAULT '';
ALTER TABLE "vendors" ADD COLUMN "mapLink" TEXT NOT NULL DEFAULT '';

-- The public profile now carries the map link too. It is added only when set, so every existing listing's snapshot reads
-- exactly as before (no spurious new version on its next edit).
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
    ) || CASE WHEN v."mapLink" <> '' THEN jsonb_build_object('mapLink', v."mapLink") ELSE '{}'::jsonb END
    FROM "vendors" v WHERE v."id" = vid),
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
