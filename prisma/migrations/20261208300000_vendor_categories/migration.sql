-- Vendor registration plan, PR 3 (8 Dec 2026): a listing can be found under more than one category.
-- Vendor.categoryId stays the primary category, so every existing page and filter keeps working.

ALTER TABLE "vendor_applications" ADD COLUMN "additionalCategoryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "vendor_categories" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "addedReason" TEXT,
    "addedById" TEXT,
    "addedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vendor_categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vendor_categories_vendorId_categoryId_key" ON "vendor_categories"("vendorId", "categoryId");
CREATE INDEX "vendor_categories_categoryId_idx" ON "vendor_categories"("categoryId");
-- One primary category per listing.
CREATE UNIQUE INDEX "vendor_categories_one_primary" ON "vendor_categories"("vendorId") WHERE "isPrimary";

ALTER TABLE "vendor_categories" ADD CONSTRAINT "vendor_categories_vendorId_fkey"
    FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendor_categories" ADD CONSTRAINT "vendor_categories_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Every existing listing: one row, its current category, primary. Nothing else changes.
INSERT INTO "vendor_categories" ("id", "vendorId", "categoryId", "isPrimary", "position")
SELECT gen_random_uuid()::text, v."id", v."categoryId", true, 0 FROM "vendors" v;

-- The primary row follows Vendor.categoryId, whichever screen or script sets it. A category that was "also offered" and becomes
-- primary keeps its row (and, later, its pricing); the old primary stays as an additional category until someone removes it.
CREATE OR REPLACE FUNCTION vendor_categories_follow_primary() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."categoryId" = OLD."categoryId" THEN
    RETURN NULL;
  END IF;
  UPDATE "vendor_categories" SET "isPrimary" = false, "updatedAt" = CURRENT_TIMESTAMP
   WHERE "vendorId" = NEW."id" AND "isPrimary" AND "categoryId" <> NEW."categoryId";
  INSERT INTO "vendor_categories" ("id", "vendorId", "categoryId", "isPrimary", "position", "updatedAt")
  VALUES (gen_random_uuid()::text, NEW."id", NEW."categoryId", true, 0, CURRENT_TIMESTAMP)
  ON CONFLICT ("vendorId", "categoryId") DO UPDATE SET "isPrimary" = true, "position" = 0, "updatedAt" = CURRENT_TIMESTAMP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendors_primary_category
AFTER INSERT OR UPDATE OF "categoryId" ON "vendors"
FOR EACH ROW EXECUTE FUNCTION vendor_categories_follow_primary();

-- The primary row cannot be removed, demoted or moved to another category while its listing exists (it goes with the listing).
CREATE OR REPLACE FUNCTION vendor_categories_guard_primary() RETURNS trigger AS $$
DECLARE
  current_primary TEXT;
BEGIN
  SELECT "categoryId" INTO current_primary FROM "vendors" WHERE "id" = OLD."vendorId";
  IF current_primary IS NULL OR NOT OLD."isPrimary" OR OLD."categoryId" <> current_primary THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'vendor_categories: the primary category of a listing cannot be removed; change the listing''s category instead';
  END IF;
  IF NOT NEW."isPrimary" OR NEW."categoryId" <> OLD."categoryId" OR NEW."vendorId" <> OLD."vendorId" THEN
    RAISE EXCEPTION 'vendor_categories: the primary category of a listing cannot be changed here; change the listing''s category instead';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vendor_categories_primary_guard
BEFORE UPDATE OR DELETE ON "vendor_categories"
FOR EACH ROW EXECUTE FUNCTION vendor_categories_guard_primary();
