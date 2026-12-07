-- Rollback for 20261207120000_payment_reversal (PR #292). Restores the schema to exactly what it was before, EXCEPT the enum value
-- PaymentStatus.REVERSED (PostgreSQL cannot drop enum values; unused, it is harmless).
-- Refuses to run if any payment was deleted (reversed) with the new feature: it never removes a financial record's history.
-- Corrections made with "Edit" (a reference or a date) are ordinary data changes: they stay, and the finance audit log keeps the before.
-- NOT a Prisma migration: run by hand only if this migration must be undone, then redeploy the previous app version.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "payments" WHERE "status"::text = 'REVERSED' OR "reversedAt" IS NOT NULL OR "reversedById" IS NOT NULL OR "reversalReason" IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: payments were deleted (reversed) - their reason and who did it would be lost';
  END IF;
END $$;
DROP TRIGGER payment_insert_not_reversed ON "payments";
DROP TRIGGER payment_reversal_rules ON "payments";
DROP FUNCTION payment_insert_not_reversed();
DROP FUNCTION payment_reversal_rules();
ALTER TABLE "payments" DROP CONSTRAINT "payments_reversedById_fkey";
ALTER TABLE "payments" DROP COLUMN "reversedAt", DROP COLUMN "reversedById", DROP COLUMN "reversalReason";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261207120000_payment_reversal';
COMMIT;
