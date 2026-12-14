-- D6 (6 Dec 2026): a quotation line may be for a custom-named function ("Mayra", "Bhaat" …), not only a standard one.
-- customFunction = true: functionLabel is the name of a function staff or the venue typed, and the wedding gets an "Other"
-- function with that name. false (every existing line): unchanged — functionLabel counts as a function only when it names a
-- standard occasion; anything else ("Accommodation") stays a service with no function.
-- Additive: one column with a constant default (no table rewrite on PostgreSQL 11+). No existing row changes meaning.

-- AlterTable
ALTER TABLE "quotation_items" ADD COLUMN "customFunction" BOOLEAN NOT NULL DEFAULT false;
