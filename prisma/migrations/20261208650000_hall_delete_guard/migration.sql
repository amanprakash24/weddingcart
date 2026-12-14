-- A hall that anything still points at is never deleted (vendor registration plan; founder's checklist 8 Dec 2026).
--
-- Before this, venue_slots (bookings, holds, quoted halls, blocks) were deleted WITH their hall (ON DELETE CASCADE) and a
-- wedding's function lost its hall (wedding_events: ON DELETE SET NULL). The app's "remove" only deletes an unused hall, but it
-- counts first and deletes second, so a hold made in between would have gone with it. Now the database refuses the delete
-- itself: such a hall can only be taken out of use. Deleting the whole business still removes its halls (its slots go too, as
-- before), so the business must already be gone for the delete to be allowed.
-- Rollback: DROP TRIGGER "venue_spaces_keep_used" ON "venue_spaces"; DROP FUNCTION "venue_spaces_keep_used"();

CREATE FUNCTION "venue_spaces_keep_used"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "businesses" WHERE "id" = OLD."businessId")
     AND (EXISTS (SELECT 1 FROM "venue_slots" WHERE "spaceId" = OLD."id")
          OR EXISTS (SELECT 1 FROM "wedding_events" WHERE "venueSpaceId" = OLD."id")) THEN
    RAISE EXCEPTION 'This hall has bookings, holds or wedding functions; take it out of use instead of deleting it.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER "venue_spaces_keep_used" BEFORE DELETE ON "venue_spaces"
  FOR EACH ROW EXECUTE FUNCTION "venue_spaces_keep_used"();
