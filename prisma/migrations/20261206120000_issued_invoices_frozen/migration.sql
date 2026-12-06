-- Issued invoices are frozen (Master instruction §12, decision D2, 6 Dec 2026).
-- An invoice is FINAL once it is issued (status leaves DRAFT, or issuedAt is set). From then on nobody — founder, staff, venue,
-- client, a script — can change what it says or delete it. Corrections go through a credit note or a separate invoice.
-- An invoice made from an accepted quotation or a confirmation is computed from frozen terms, so its contents are frozen from
-- the moment it is created, even while it is still a draft.
-- What may still move on a final invoice: its payment state (status forward, amountPaid, issuedAt once), the links that attach
-- it to a wedding / booking / customer once they exist (null → value only), creditedAmount (credit-note trigger only) and the
-- void columns (rules in invoice_credit_void_guard). Additive only: no existing row is changed by this migration.

CREATE FUNCTION invoice_is_final(inv "invoices") RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT inv."status" <> 'DRAFT' OR inv."issuedAt" IS NOT NULL
$$;

CREATE FUNCTION invoice_is_generated(inv "invoices") RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT inv."quotationId" IS NOT NULL OR inv."confirmationId" IS NOT NULL
$$;

CREATE FUNCTION invoice_issued_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF invoice_is_final(OLD) OR invoice_is_generated(OLD) THEN
      RAISE EXCEPTION 'Invoice % is issued: it can never be deleted — issue a credit note instead', OLD."invoiceNumber";
    END IF;
    RETURN OLD;
  END IF;

  -- Leaving DRAFT is issuing: stamp the moment once.
  IF NEW."status" <> 'DRAFT' AND NEW."issuedAt" IS NULL THEN
    NEW."issuedAt" := now();
  END IF;
  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  IF invoice_is_final(OLD) OR invoice_is_generated(OLD) THEN
    IF (NEW."invoiceNumber", NEW."legacyMongoId", NEW."clientName", NEW."clientPhone", NEW."clientEmail", NEW."clientCity",
        NEW."eventDate", NEW."eventType", NEW."subtotal", NEW."discount", NEW."gstEnabled", NEW."gstAmount", NEW."sellerGstin",
        NEW."total", NEW."notes", NEW."kind", NEW."quotationId", NEW."confirmationId", NEW."createdAt", NEW."businessId")
       IS DISTINCT FROM
       (OLD."invoiceNumber", OLD."legacyMongoId", OLD."clientName", OLD."clientPhone", OLD."clientEmail", OLD."clientCity",
        OLD."eventDate", OLD."eventType", OLD."subtotal", OLD."discount", OLD."gstEnabled", OLD."gstAmount", OLD."sellerGstin",
        OLD."total", OLD."notes", OLD."kind", OLD."quotationId", OLD."confirmationId", OLD."createdAt", OLD."businessId") THEN
      RAISE EXCEPTION 'Invoice % is issued: its contents can never be changed — issue a credit note or a separate invoice', OLD."invoiceNumber";
    END IF;
    IF (OLD."weddingId" IS NOT NULL AND NEW."weddingId" IS DISTINCT FROM OLD."weddingId")
       OR (OLD."bookingId" IS NOT NULL AND NEW."bookingId" IS DISTINCT FROM OLD."bookingId")
       OR (OLD."customerId" IS NOT NULL AND NEW."customerId" IS DISTINCT FROM OLD."customerId") THEN
      RAISE EXCEPTION 'Invoice % is issued: it cannot be moved to another wedding, booking or customer', OLD."invoiceNumber";
    END IF;
  END IF;

  IF invoice_is_final(OLD) THEN
    IF NEW."status" = 'DRAFT' THEN
      RAISE EXCEPTION 'Invoice % is issued: it cannot go back to draft', OLD."invoiceNumber";
    END IF;
    IF NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt" AND OLD."issuedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Invoice % is issued: its issue date cannot change', OLD."invoiceNumber";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invoice_issued_frozen BEFORE INSERT OR UPDATE OR DELETE ON "invoices" FOR EACH ROW EXECUTE FUNCTION invoice_issued_frozen();

-- Lines of a final invoice never change. Lines of an invoice made from a quotation/confirmation are written once, when it is made.
CREATE FUNCTION invoice_items_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv "invoices";
BEGIN
  SELECT * INTO inv FROM "invoices" WHERE "id" = COALESCE(NEW."invoiceId", OLD."invoiceId");
  IF NOT FOUND THEN
    RETURN COALESCE(NEW, OLD); -- the draft invoice itself is being deleted (cascade)
  END IF;
  IF invoice_is_final(inv) OR (TG_OP <> 'INSERT' AND invoice_is_generated(inv)) THEN
    RAISE EXCEPTION 'Invoice % is issued: its lines can never be changed', inv."invoiceNumber";
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId" THEN
    RAISE EXCEPTION 'An invoice line cannot be moved to another invoice';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER invoice_items_frozen BEFORE INSERT OR UPDATE OR DELETE ON "invoice_items" FOR EACH ROW EXECUTE FUNCTION invoice_items_frozen();
