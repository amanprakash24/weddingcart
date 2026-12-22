-- Venue → vendor jobs (22 Dec 2026). A venue can now book a Vivah OS vendor for one of its own events, so vendor bookings, work
-- orders, adjustments, payments and payouts can belong to a venue, not only to Shaadi Shopping. These tables carry no businessId of
-- their own (their event's business is their owner), so the finance log recorded them with businessId NULL — and the founder's
-- reconciliation counts NULL as Shaadi Shopping's. That would put a venue's vendor money in front of the founder (decision 5: not by
-- default).
--
-- The audit function now looks up the event's business for those five tables. Additive and safe: the same function, the same
-- triggers, one extra lookup when the row has no businessId; nothing already logged is changed (finance_events is append-only).

CREATE OR REPLACE FUNCTION finance_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb;
  n jsonb;
  ch text[] := ARRAY[]::text[];
  biz text;
  r jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD) - 'updatedAt'; END IF;
  IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW) - 'updatedAt'; END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(array_agg(k ORDER BY k COLLATE "C"), ARRAY[]::text[]) INTO ch FROM jsonb_object_keys(n) AS k WHERE n -> k IS DISTINCT FROM o -> k;
    IF cardinality(ch) = 0 THEN RETURN NULL; END IF; -- only updatedAt moved: nothing to record
  END IF;
  r := coalesce(n, o);
  biz := r ->> 'businessId';
  IF biz IS NULL THEN
    -- vendor money belongs to the business of the event it is for (a deleted parent leaves it NULL, as before)
    IF TG_TABLE_NAME = 'vendor_bookings' THEN
      SELECT w."businessId" INTO biz FROM "weddings" w WHERE w."id" = r ->> 'weddingId';
    ELSIF TG_TABLE_NAME IN ('vendor_payments', 'vendor_work_orders', 'payouts') THEN
      SELECT w."businessId" INTO biz FROM "vendor_bookings" vb JOIN "weddings" w ON w."id" = vb."weddingId" WHERE vb."id" = r ->> 'vendorBookingId';
    ELSIF TG_TABLE_NAME = 'work_order_adjustments' THEN
      SELECT w."businessId" INTO biz FROM "vendor_work_orders" wo JOIN "vendor_bookings" vb ON vb."id" = wo."vendorBookingId" JOIN "weddings" w ON w."id" = vb."weddingId" WHERE wo."id" = r ->> 'workOrderId';
    END IF;
  END IF;
  INSERT INTO "finance_events" ("tableName", "rowId", "action", "actorId", "reason", "businessId", "changed", "before", "after")
  VALUES (
    TG_TABLE_NAME,
    r ->> 'id',
    TG_OP,
    nullif(current_setting('app.actor_id', true), ''),
    nullif(current_setting('app.finance_reason', true), ''),
    biz,
    ch,
    o,
    n
  );
  RETURN NULL;
END;
$$;
