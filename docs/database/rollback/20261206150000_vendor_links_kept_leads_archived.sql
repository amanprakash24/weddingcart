-- Rollback for 20261206150000_vendor_links_kept_leads_archived. Run only with the founder's approval, after a verified backup.
-- Refuses (and changes nothing) once a lead has been archived or a vendor link has been kept: rolling back then would bring the
-- archived leads back into the lists and stop the kept vendor links, which is what the migration exists to prevent.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "leads" WHERE "archivedAt" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "enquiries" WHERE "archivedAt" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "consultations" WHERE "archivedAt" IS NOT NULL)
     OR EXISTS (SELECT 1 FROM "vendor_quote_earlier_links") THEN
    RAISE EXCEPTION 'Not rolled back: leads have been archived or vendor links kept since the migration';
  END IF;
END $$;

DROP TRIGGER IF EXISTS vendor_enquiry_link_delete_rule ON "vendor_enquiries";
DROP FUNCTION IF EXISTS vendor_enquiry_link_delete_rule();
DROP TRIGGER IF EXISTS vendor_quote_earlier_link_rules ON "vendor_quote_earlier_links";
DROP FUNCTION IF EXISTS vendor_quote_earlier_link_rules();
DROP TRIGGER IF EXISTS vendor_quote_link_kept ON "vendor_enquiries";
DROP FUNCTION IF EXISTS vendor_quote_link_kept();
DROP TABLE IF EXISTS "vendor_quote_earlier_links";
ALTER TABLE "consultations" DROP COLUMN IF EXISTS "archivedAt", DROP COLUMN IF EXISTS "archivedById";
ALTER TABLE "enquiries" DROP COLUMN IF EXISTS "archivedAt", DROP COLUMN IF EXISTS "archivedById";
ALTER TABLE "leads" DROP COLUMN IF EXISTS "archivedAt", DROP COLUMN IF EXISTS "archivedById";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261206150000_vendor_links_kept_leads_archived';

COMMIT;
