-- 2 Dec 2026: deleting a wedding function no longer deletes its services. Since PR A a service (vendor_bookings) belongs to its wedding
-- and its function is optional, so the link to the function is cleared instead — a cancelled service and its cancelled work order stay
-- in the wedding's history. Constraint change only; no rows change.
ALTER TABLE "vendor_bookings" DROP CONSTRAINT "vendor_bookings_weddingEventId_fkey";
ALTER TABLE "vendor_bookings" ADD CONSTRAINT "vendor_bookings_weddingEventId_fkey" FOREIGN KEY ("weddingEventId") REFERENCES "wedding_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
