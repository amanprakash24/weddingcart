-- Rollback for 20261206130000_quotation_links_kept (PR #288). Restores the schema exactly as it was before.
-- Refuses to run once any earlier link was kept: removing one would make a link the couple were given stop working.
-- NOT a Prisma migration: run by hand only if this migration must be undone. Afterwards redeploy the previous app version.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "quotation_earlier_links") THEN
    RAISE EXCEPTION 'Earlier quotation links are kept: rolling back would stop them working. Not rolled back.';
  END IF;
END $$;
DROP TRIGGER quotation_shared_link_kept ON "quotations";
DROP FUNCTION quotation_shared_link_kept();
DROP TRIGGER quotation_earlier_link_rules ON "quotation_earlier_links";
DROP FUNCTION quotation_earlier_link_rules();
DROP TABLE "quotation_earlier_links";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261206130000_quotation_links_kept';
COMMIT;
