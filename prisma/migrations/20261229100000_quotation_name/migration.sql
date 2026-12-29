-- "Edit details" on a lead (29 Dec 2026): the quotation, agreement and invoice can carry another person's name (a parent), while the
-- contact stays who enquired. Additive only: null = the contact's own name, as before.
ALTER TABLE "enquiries" ADD COLUMN "quotationName" TEXT;
ALTER TABLE "consultations" ADD COLUMN "quotationName" TEXT;
