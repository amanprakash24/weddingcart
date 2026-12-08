-- Vendor registration plan, PR 5b (8 Dec 2026), decision 9: the history of every hall's names, so each reserved date can show the
-- name it was booked under ("Grand Hall (booked as Royal Hall)"). A lookup by date, not a copy on each booking: the booking and
-- reservation code is not changed. Only adds.

CREATE TABLE "venue_space_names" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "spaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "validFrom" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  CONSTRAINT "venue_space_names_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "venue_space_names_spaceId_validFrom_idx" ON "venue_space_names"("spaceId", "validFrom");
ALTER TABLE "venue_space_names" ADD CONSTRAINT "venue_space_names_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "venue_spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing halls: one row each with today's name, from the hall's creation (renames before today were never recorded, so dates
-- reserved before this migration show the name the hall has today — the one limit of the fix).
INSERT INTO "venue_space_names" ("spaceId", "name", "validFrom")
SELECT "id", "name", "createdAt" FROM "venue_spaces";

-- Written by the database whenever a hall is made or renamed, whichever screen or script does it. Stamped in UTC like every
-- Prisma timestamp (a bare clock_timestamp() would follow the session's time zone and land hours off the slots' times).
CREATE OR REPLACE FUNCTION venue_space_name_history() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."name" IS DISTINCT FROM OLD."name" THEN
    INSERT INTO "venue_space_names" ("spaceId", "name", "validFrom") VALUES (NEW."id", NEW."name", clock_timestamp() AT TIME ZONE 'UTC');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "venue_spaces_name_history"
AFTER INSERT OR UPDATE OF "name" ON "venue_spaces"
FOR EACH ROW EXECUTE FUNCTION venue_space_name_history();

-- Append-only: a history row is never changed; it is removed only together with its hall (a hall with reserved dates is never
-- deleted — Venue OS takes it out of use instead).
CREATE OR REPLACE FUNCTION venue_space_names_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "venue_spaces" WHERE "id" = OLD."spaceId") THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Hall name history cannot be changed or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "venue_space_names_append_only"
BEFORE UPDATE OR DELETE ON "venue_space_names"
FOR EACH ROW EXECUTE FUNCTION venue_space_names_append_only();
