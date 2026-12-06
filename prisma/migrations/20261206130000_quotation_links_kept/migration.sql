-- A shared quotation link never stops working (decision on PR #288, 6 Dec 2026).
-- Once a quotation has been sent, the link the couple were given keeps working for good: "Create a new link" adds a link and keeps
-- the earlier one here (quotation_earlier_links), and nothing may clear or replace a sent quotation's link without keeping it.
-- Before a quotation is sent (DRAFT / READY_TO_SHARE: the WhatsApp message was not confirmed as sent) staff may still discard its
-- links ("Not sent"). Additive: one new empty table and two rules; no existing row is changed. All or nothing (see 20261206120000).

BEGIN;

-- CreateTable
CREATE TABLE "quotation_earlier_links" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3),
    "keptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotation_earlier_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quotation_earlier_links_tokenHash_key" ON "quotation_earlier_links"("tokenHash");

-- CreateIndex
CREATE INDEX "quotation_earlier_links_quotationId_idx" ON "quotation_earlier_links"("quotationId");

-- AddForeignKey (a quotation is deleted only as a never-sent draft or with its whole lead; its kept links go with it)
ALTER TABLE "quotation_earlier_links" ADD CONSTRAINT "quotation_earlier_links_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A sent quotation's link is never cleared or replaced unless it has been kept as an earlier link first.
CREATE FUNCTION quotation_shared_link_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."customerTokenHash" IS NOT NULL
     AND NEW."customerTokenHash" IS DISTINCT FROM OLD."customerTokenHash"
     AND OLD."status" NOT IN ('DRAFT', 'READY_TO_SHARE')
     AND NOT EXISTS (SELECT 1 FROM "quotation_earlier_links" k WHERE k."tokenHash" = OLD."customerTokenHash" AND k."quotationId" = OLD."id") THEN
    RAISE EXCEPTION 'Quotation %: the link the couple were given must keep working', OLD."quotationNumber";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER quotation_shared_link_kept BEFORE UPDATE OF "customerTokenHash" ON "quotations"
  FOR EACH ROW EXECUTE FUNCTION quotation_shared_link_kept();

-- A kept link is never changed; it is removed only with an unsent quotation's links ("Not sent") or with its quotation.
CREATE FUNCTION quotation_earlier_link_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A kept quotation link is never changed';
  END IF;
  SELECT q."status"::text INTO st FROM "quotations" q WHERE q."id" = OLD."quotationId";
  IF st IS NOT NULL AND st NOT IN ('DRAFT', 'READY_TO_SHARE') THEN
    RAISE EXCEPTION 'A link of a sent quotation keeps working: it is never removed';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER quotation_earlier_link_rules BEFORE UPDATE OR DELETE ON "quotation_earlier_links"
  FOR EACH ROW EXECUTE FUNCTION quotation_earlier_link_rules();

COMMIT;
