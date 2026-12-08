-- Vendor registration plan, PR 6 (8 Dec 2026): each listing category's short question section (cuisines, deliverables …),
-- checked in lib/vendorCategories/questions.ts. Adds one nullable column; nothing existing changes.
ALTER TABLE "vendor_categories" ADD COLUMN "answers" JSONB;
