-- Children coming with a guest (7 Dec 2026). Adds one column with a default; no existing row or value changes.
-- From this date "accompanyingGuests" is the adults with the guest (older counts read as adults).
ALTER TABLE "guests" ADD COLUMN "childrenCount" INTEGER NOT NULL DEFAULT 0;
