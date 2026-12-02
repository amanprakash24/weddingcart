-- PR B (2 Dec 2026): the vendor quotation — the existing vendor enquiry (availability request) gains lines, a note, a typed advance
-- and a private link. Additive only: one new table, new nullable columns; existing enquiries and answers are untouched.

CREATE TYPE "VendorQuoteLineStatus" AS ENUM ('WAITING', 'VENDOR_PROPOSED', 'AGREED', 'DECLINED');

ALTER TABLE "vendor_enquiries"
  ADD COLUMN "quoteNote" TEXT,
  ADD COLUMN "vendorAdvance" INTEGER,
  ADD COLUMN "quoteTokenHash" TEXT,
  ADD COLUMN "quoteSentAt" TIMESTAMP(3),
  ADD COLUMN "quoteViewedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "vendor_enquiries_quoteTokenHash_key" ON "vendor_enquiries"("quoteTokenHash");
ALTER TABLE "vendor_enquiries" ADD CONSTRAINT "vendor_enquiries_vendorAdvance_positive" CHECK ("vendorAdvance" IS NULL OR "vendorAdvance" > 0);

CREATE TABLE "vendor_quote_lines" (
    "id" TEXT NOT NULL,
    "enquiryId" TEXT NOT NULL,
    "quotationItemId" TEXT,
    "position" INTEGER NOT NULL,
    "functionLabel" TEXT,
    "eventDate" TIMESTAMP(3),
    "category" TEXT,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "ourRate" INTEGER,
    "vendorRate" INTEGER,
    "agreedRate" INTEGER,
    "status" "VendorQuoteLineStatus" NOT NULL DEFAULT 'WAITING',
    "vendorNote" TEXT,
    "answeredAt" TIMESTAMP(3),
    "agreedAt" TIMESTAMP(3),
    "agreedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vendor_quote_lines_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vendor_quote_lines_enquiryId_idx" ON "vendor_quote_lines"("enquiryId");
ALTER TABLE "vendor_quote_lines" ADD CONSTRAINT "vendor_quote_lines_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "vendor_enquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendor_quote_lines" ADD CONSTRAINT "vendor_quote_lines_quotationItemId_fkey" FOREIGN KEY ("quotationItemId") REFERENCES "quotation_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Rates are whole rupees above zero; an agreed line has its agreed rate; a proposed line has the vendor's rate.
ALTER TABLE "vendor_quote_lines" ADD CONSTRAINT "vendor_quote_lines_amounts_valid" CHECK (
  "quantity" > 0
  AND ("ourRate" IS NULL OR "ourRate" > 0)
  AND ("vendorRate" IS NULL OR "vendorRate" > 0)
  AND ("agreedRate" IS NULL OR "agreedRate" > 0)
  AND (("status" = 'AGREED') = ("agreedRate" IS NOT NULL))
  AND ("status" <> 'VENDOR_PROPOSED' OR "vendorRate" IS NOT NULL)
);

-- An agreed line is a record: its rate and quantity never change afterwards (a later change is made on the wedding, as an adjustment).
CREATE OR REPLACE FUNCTION vendor_quote_line_agreed_frozen() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'AGREED' AND (NEW."status" <> 'AGREED' OR NEW."agreedRate" <> OLD."agreedRate" OR NEW."quantity" <> OLD."quantity") THEN
    RAISE EXCEPTION 'An agreed vendor rate cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER vendor_quote_line_agreed_frozen BEFORE UPDATE ON "vendor_quote_lines" FOR EACH ROW EXECUTE FUNCTION vendor_quote_line_agreed_frozen();
