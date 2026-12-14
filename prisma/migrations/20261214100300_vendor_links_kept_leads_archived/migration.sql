-- Nothing shared is ever lost (decisions of 6 Dec 2026).
--
-- 1. Leads are archived, never deleted. "Delete this lead" (and the older delete endpoints) now set archivedAt: the lead leaves the
--    lists and counts, but its quotations, their versions, its vendor requests and every link already shared stay. A lead with a
--    quotation could never be deleted by the database anyway (quotations → lead is RESTRICT); this keeps the app from deleting the
--    quotations first.
-- 2. A vendor quotation link, once sent, keeps working for good. Sending the link again adds a link and keeps the earlier one here
--    (vendor_quote_earlier_links); nothing may clear or replace a sent link without keeping it, a kept link is never changed or
--    removed while its vendor request exists, and a vendor request whose link was sent is never deleted on its own.
--
-- Additive: three nullable columns, one new empty table, three rules; no existing row is changed. All or nothing.

BEGIN;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN "archivedAt" TIMESTAMP(3), ADD COLUMN "archivedById" TEXT;
ALTER TABLE "enquiries" ADD COLUMN "archivedAt" TIMESTAMP(3), ADD COLUMN "archivedById" TEXT;
ALTER TABLE "consultations" ADD COLUMN "archivedAt" TIMESTAMP(3), ADD COLUMN "archivedById" TEXT;

-- CreateTable
CREATE TABLE "vendor_quote_earlier_links" (
    "id" TEXT NOT NULL,
    "vendorEnquiryId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "keptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_quote_earlier_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vendor_quote_earlier_links_tokenHash_key" ON "vendor_quote_earlier_links"("tokenHash");

-- CreateIndex
CREATE INDEX "vendor_quote_earlier_links_vendorEnquiryId_idx" ON "vendor_quote_earlier_links"("vendorEnquiryId");

-- AddForeignKey (a kept link goes only with its vendor request, and that request is never deleted on its own once a link was sent)
ALTER TABLE "vendor_quote_earlier_links" ADD CONSTRAINT "vendor_quote_earlier_links_vendorEnquiryId_fkey" FOREIGN KEY ("vendorEnquiryId") REFERENCES "vendor_enquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A sent vendor link is never cleared or replaced unless it has been kept as an earlier link first.
CREATE FUNCTION vendor_quote_link_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."quoteTokenHash" IS NOT NULL
     AND NEW."quoteTokenHash" IS DISTINCT FROM OLD."quoteTokenHash"
     AND NOT EXISTS (SELECT 1 FROM "vendor_quote_earlier_links" k WHERE k."tokenHash" = OLD."quoteTokenHash" AND k."vendorEnquiryId" = OLD."id") THEN
    RAISE EXCEPTION 'Vendor request %: the link the vendor was sent must keep working', OLD."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER vendor_quote_link_kept BEFORE UPDATE OF "quoteTokenHash" ON "vendor_enquiries"
  FOR EACH ROW EXECUTE FUNCTION vendor_quote_link_kept();

-- A kept vendor link is never changed, and never removed while its vendor request exists.
CREATE FUNCTION vendor_quote_earlier_link_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A kept vendor quotation link is never changed';
  END IF;
  IF EXISTS (SELECT 1 FROM "vendor_enquiries" e WHERE e."id" = OLD."vendorEnquiryId") THEN
    RAISE EXCEPTION 'A vendor quotation link that was sent keeps working: it is never removed';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER vendor_quote_earlier_link_rules BEFORE UPDATE OR DELETE ON "vendor_quote_earlier_links"
  FOR EACH ROW EXECUTE FUNCTION vendor_quote_earlier_link_rules();

-- A vendor request whose link was sent is never deleted on its own. (It can go only together with its whole lead record, which
-- the app no longer deletes, and which the database already refuses while the lead has a quotation.)
CREATE FUNCTION vendor_enquiry_link_delete_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."quoteTokenHash" IS NOT NULL
     AND (EXISTS (SELECT 1 FROM "leads" x WHERE x."id" = OLD."leadId")
       OR EXISTS (SELECT 1 FROM "enquiries" x WHERE x."id" = OLD."enquiryId")
       OR EXISTS (SELECT 1 FROM "consultations" x WHERE x."id" = OLD."consultationId")
       OR (OLD."leadId" IS NULL AND OLD."enquiryId" IS NULL AND OLD."consultationId" IS NULL)) THEN
    RAISE EXCEPTION 'Vendor request %: a link was sent to the vendor, so it is kept', OLD."id";
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER vendor_enquiry_link_delete_rule BEFORE DELETE ON "vendor_enquiries"
  FOR EACH ROW EXECUTE FUNCTION vendor_enquiry_link_delete_rule();

COMMIT;
