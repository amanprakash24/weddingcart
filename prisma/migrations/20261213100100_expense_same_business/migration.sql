-- Venue OS money-out, step 1 fix (13 Dec 2026, acceptance finding F1): an expense's supplier and booking must be the same
-- business's as the expense, whatever code path writes. The app already only offers the business's own; this makes the database
-- refuse the rest (as supplier bills already do). Additive: one function and one trigger on a table that is new in this release.

CREATE FUNCTION business_expense_same_business() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."supplierId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "suppliers" WHERE "id" = NEW."supplierId" AND "businessId" = NEW."businessId") THEN
    RAISE EXCEPTION 'The supplier belongs to another business';
  END IF;
  IF NEW."weddingId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "weddings" WHERE "id" = NEW."weddingId" AND "businessId" = NEW."businessId") THEN
    RAISE EXCEPTION 'The booking belongs to another business';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER business_expense_same_business BEFORE INSERT OR UPDATE OF "supplierId", "weddingId", "businessId" ON "business_expenses"
  FOR EACH ROW EXECUTE FUNCTION business_expense_same_business();
