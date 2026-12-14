-- Areas list (10 Dec 2026): one row per locality in a city, so the same place is always the same area. Listings and registrations
-- pick an area from the list; a name that is not there yet becomes a suggestion for the team. vendors.area (text) stays and keeps
-- the area's name, so the existing /venues/patna/<area> pages read it exactly as before.
--
-- Additive: a new table, two nullable link columns, one text column with a default. Data: the five Patna areas that already have a
-- page are added, and listings whose `area` is exactly one of them are linked to it. No existing value changes.
--
-- Rollback:
--   ALTER TABLE "vendors" DROP COLUMN "areaId";
--   ALTER TABLE "vendor_applications" DROP COLUMN "areaId", DROP COLUMN "areaSuggestion";
--   DROP TABLE "areas"; DROP TYPE "AreaStatus";

CREATE TYPE "AreaStatus" AS ENUM ('ACTIVE', 'SUGGESTED', 'MERGED');

CREATE TABLE "areas" (
  "id" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status" "AreaStatus" NOT NULL DEFAULT 'ACTIVE',
  "mergedIntoId" TEXT,
  "mergedVendorIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "statusBeforeMerge" "AreaStatus",
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "areas_pkey" PRIMARY KEY ("id"),
  -- A city key is lower-case letters, digits and dashes; a slug the same. Names are never blank.
  CONSTRAINT "areas_city_key_check" CHECK ("city" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT "areas_slug_check" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT "areas_name_check" CHECK (length(btrim("name")) BETWEEN 2 AND 60),
  -- Only a merged area points at another one, and never at itself.
  CONSTRAINT "areas_merge_check" CHECK ((("status" = 'MERGED') = ("mergedIntoId" IS NOT NULL)) AND ("mergedIntoId" IS DISTINCT FROM "id"))
);
CREATE UNIQUE INDEX "areas_city_slug_key" ON "areas"("city", "slug");
CREATE INDEX "areas_city_status_idx" ON "areas"("city", "status");
ALTER TABLE "areas" ADD CONSTRAINT "areas_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "vendors" ADD COLUMN "areaId" TEXT;
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "vendors_areaId_idx" ON "vendors"("areaId");

ALTER TABLE "vendor_applications" ADD COLUMN "areaId" TEXT;
ALTER TABLE "vendor_applications" ADD COLUMN "areaSuggestion" TEXT NOT NULL DEFAULT '';
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The five Patna areas that already have a page (lib/home/areas.ts).
INSERT INTO "areas" ("id", "city", "name", "slug", "status", "updatedAt") VALUES
  (gen_random_uuid()::text, 'patna', 'Bailey Road', 'bailey-road', 'ACTIVE', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'patna', 'Boring Road', 'boring-road', 'ACTIVE', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'patna', 'Danapur', 'danapur', 'ACTIVE', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'patna', 'Kankarbagh', 'kankarbagh', 'ACTIVE', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'patna', 'Saguna Mor', 'saguna-mor', 'ACTIVE', CURRENT_TIMESTAMP);

-- Listings already set to one of them (the team's old five-item dropdown) are linked; their `area` text is unchanged.
UPDATE "vendors" v SET "areaId" = a."id"
FROM "areas" a
WHERE a."city" = 'patna' AND lower(btrim(v."city")) = 'patna' AND lower(btrim(v."area")) = lower(a."name");
