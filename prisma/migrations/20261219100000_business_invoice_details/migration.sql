-- Business invoice details (19 Dec 2026): the address and email printed under the logo on invoices, receipts and quotations.
-- Two optional columns; nothing existing changes.
ALTER TABLE "businesses" ADD COLUMN "invoiceAddress" TEXT;
ALTER TABLE "businesses" ADD COLUMN "invoiceEmail" TEXT;
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_invoice_address_len" CHECK ("invoiceAddress" IS NULL OR char_length("invoiceAddress") <= 400);
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_invoice_email_len" CHECK ("invoiceEmail" IS NULL OR char_length("invoiceEmail") <= 200);
