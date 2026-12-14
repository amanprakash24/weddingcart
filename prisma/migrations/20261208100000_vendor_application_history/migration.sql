-- Vendor registration review history (vendor registration plan, PR 1, 8 Dec 2026). Additive: three status values, one new table,
-- one function and two triggers. No existing row changes; every existing application gets one history row describing the state
-- it was found in, because what happened to it before this day was never recorded.

ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'ON_HOLD';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'INFO_NEEDED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'ARCHIVED';

CREATE TABLE "vendor_application_events" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromStatus" "ApplicationStatus",
    "toStatus" "ApplicationStatus" NOT NULL,
    "reason" TEXT,
    "message" TEXT,
    "actorId" TEXT,
    "actorName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_application_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vendor_application_events_applicationId_createdAt_idx" ON "vendor_application_events"("applicationId", "createdAt");

ALTER TABLE "vendor_application_events" ADD CONSTRAINT "vendor_application_events_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "vendor_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Append-only. A history row can never be changed. It cannot be deleted on its own either: the only delete let through is the one
-- that comes with deleting its application (ON DELETE CASCADE above — by then the application row is gone), and the app never
-- deletes applications any more ("Delete" archives). Emptying the table is refused too.
CREATE FUNCTION vendor_application_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN -- nested, not AND: OLD does not exist in the statement-level TRUNCATE trigger
    IF NOT EXISTS (SELECT 1 FROM "vendor_applications" WHERE "id" = OLD."applicationId") THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'vendor_application_events is append-only: % refused', TG_OP;
END;
$$;

CREATE TRIGGER vendor_application_events_no_change BEFORE UPDATE OR DELETE ON "vendor_application_events" FOR EACH ROW EXECUTE FUNCTION vendor_application_events_append_only();
CREATE TRIGGER vendor_application_events_no_truncate BEFORE TRUNCATE ON "vendor_application_events" FOR EACH STATEMENT EXECUTE FUNCTION vendor_application_events_append_only();

-- One row per existing application: the state it was in when history began. No person (recorded by the system).
INSERT INTO "vendor_application_events" ("id", "applicationId", "kind", "fromStatus", "toStatus", "reason")
SELECT gen_random_uuid()::text, "id", 'RECORDED', NULL, "status", 'Recorded when review history began; earlier changes were not kept'
FROM "vendor_applications";
