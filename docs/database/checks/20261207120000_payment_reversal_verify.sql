-- #292 release: READ-ONLY checks after the migration. Every line must read as described in the runbook.
BEGIN READ ONLY;
SELECT 'migration' AS check, migration_name, finished_at IS NOT NULL AS finished, rolled_back_at IS NULL AS not_rolled_back, applied_steps_count
  FROM "_prisma_migrations" WHERE migration_name = '20261207120000_payment_reversal';
SELECT 'enum REVERSED' AS check, count(*) AS present FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'PaymentStatus' AND e.enumlabel = 'REVERSED';
SELECT 'columns' AS check, string_agg(column_name || ':' || data_type || ':' || is_nullable, ', ' ORDER BY column_name) AS cols
  FROM information_schema.columns WHERE table_name = 'payments' AND column_name IN ('reversedAt','reversedById','reversalReason');
SELECT 'fk' AS check, conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'payments_reversedById_fkey';
SELECT 'triggers on payments' AS check, string_agg(tgname, ', ' ORDER BY tgname) FROM pg_trigger WHERE tgrelid = '"payments"'::regclass AND NOT tgisinternal;
SELECT 'reversed payments (expect 0 right after release)' AS check, count(*) FROM "payments" WHERE status::text = 'REVERSED' OR "reversedAt" IS NOT NULL OR "reversalReason" IS NOT NULL;
SELECT 'base tables' AS check, count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
ROLLBACK;
