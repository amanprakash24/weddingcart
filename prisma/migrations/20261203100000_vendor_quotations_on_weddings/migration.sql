-- PR B part 2 (2 Dec 2026): vendor quotations on a wedding. A vendor enquiry can belong to a wedding (started there, or moved there when
-- the customer's booking became the wedding), and each of its lines can price one of the wedding's services. Additive only.
ALTER TABLE "vendor_enquiries" ADD COLUMN "weddingId" TEXT;
CREATE INDEX "vendor_enquiries_weddingId_idx" ON "vendor_enquiries"("weddingId");
ALTER TABLE "vendor_enquiries" ADD CONSTRAINT "vendor_enquiries_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "weddings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "vendor_quote_lines" ADD COLUMN "vendorBookingId" TEXT;
CREATE INDEX "vendor_quote_lines_vendorBookingId_idx" ON "vendor_quote_lines"("vendorBookingId");
ALTER TABLE "vendor_quote_lines" ADD CONSTRAINT "vendor_quote_lines_vendorBookingId_fkey" FOREIGN KEY ("vendorBookingId") REFERENCES "vendor_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
