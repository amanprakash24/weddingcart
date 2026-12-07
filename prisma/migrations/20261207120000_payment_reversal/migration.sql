-- A payment recorded by mistake is reversed, never deleted (7 Dec 2026). The row stays, marked REVERSED with who, when and why, and
-- stops counting as money received everywhere (every reader counts status = 'SUCCESS' only). The finance audit trigger already logs
-- the change. IF NOT EXISTS: an enum value cannot be dropped, so a re-apply after a rollback must not fail on it.
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'REVERSED';

ALTER TABLE "payments" ADD COLUMN "reversedAt" TIMESTAMP(3),
ADD COLUMN "reversedById" TEXT,
ADD COLUMN "reversalReason" TEXT;

ALTER TABLE "payments" ADD CONSTRAINT "payments_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Database rules, whatever the app does:
--   * a reversed payment is final: it never changes again;
--   * reversing changes nothing but the status and the reversal fields, needs a reason, and only a successful manual payment
--     (money through Razorpay is refunded in Razorpay, not reversed here);
--   * the reversal fields are set only by a reversal.
CREATE FUNCTION payment_reversal_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status"::text = 'REVERSED' THEN
    RAISE EXCEPTION 'This payment was reversed: it cannot be changed';
  END IF;
  IF NEW."status"::text = 'REVERSED' THEN
    IF OLD."status"::text <> 'SUCCESS' THEN RAISE EXCEPTION 'Only a received payment can be reversed'; END IF;
    IF OLD."razorpayPaymentId" IS NOT NULL THEN RAISE EXCEPTION 'A Razorpay payment is refunded in Razorpay, not reversed'; END IF;
    IF NEW."reversalReason" IS NULL OR length(btrim(NEW."reversalReason")) < 3 THEN RAISE EXCEPTION 'Say why the payment is reversed'; END IF;
    IF NEW."reversedAt" IS NULL THEN RAISE EXCEPTION 'A reversal needs its time'; END IF;
    IF NEW."amount" <> OLD."amount" OR NEW."invoiceId" <> OLD."invoiceId" OR NEW."method" <> OLD."method" OR NEW."paidAt" <> OLD."paidAt"
       OR NEW."reference" IS DISTINCT FROM OLD."reference" OR NEW."recordedById" IS DISTINCT FROM OLD."recordedById"
       OR NEW."receiptId" IS DISTINCT FROM OLD."receiptId" OR NEW."businessId" <> OLD."businessId" THEN
      RAISE EXCEPTION 'Reversing a payment changes nothing else about it';
    END IF;
  ELSIF NEW."reversedAt" IS NOT NULL OR NEW."reversedById" IS NOT NULL OR NEW."reversalReason" IS NOT NULL THEN
    RAISE EXCEPTION 'The reversal fields are set only by reversing the payment';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payment_reversal_rules BEFORE UPDATE ON "payments" FOR EACH ROW EXECUTE FUNCTION payment_reversal_rules();

-- A new payment never arrives already reversed.
CREATE FUNCTION payment_insert_not_reversed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status"::text = 'REVERSED' OR NEW."reversedAt" IS NOT NULL OR NEW."reversedById" IS NOT NULL OR NEW."reversalReason" IS NOT NULL THEN
    RAISE EXCEPTION 'A payment is recorded as received, then reversed — never recorded reversed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payment_insert_not_reversed BEFORE INSERT ON "payments" FOR EACH ROW EXECUTE FUNCTION payment_insert_not_reversed();
