-- #292 release: READ-ONLY fingerprint of the money data the migration must not change. Run before and after; outputs must match.
BEGIN READ ONLY;
SELECT 'payments' AS t, count(*) AS rows, coalesce(sum(amount),0) AS amount,
       md5(coalesce(string_agg(concat_ws('|', id, "invoiceId", amount, method, status::text, "paidAt", reference, "receiptId", "recordedById"), ',' ORDER BY id), '')) AS hash
  FROM "payments";
SELECT 'payments by status' AS t, status::text, count(*), sum(amount) FROM "payments" GROUP BY status ORDER BY 2;
SELECT 'invoices' AS t, count(*) AS rows,
       md5(coalesce(string_agg(concat_ws('|', id, status::text, total, "amountPaid", "creditedAmount", "issuedAt", "voidedAt"), ',' ORDER BY id), '')) AS hash
  FROM "invoices";
SELECT 'agreements' AS t, count(*) AS rows,
       md5(coalesce(string_agg(concat_ws('|', id, "holdStartedAt", "holdExpiresAt", "confirmedAt", "confirmationAmount"), ',' ORDER BY id), '')) AS hash
  FROM "commercial_agreements";
SELECT 'finance_events' AS t, count(*) AS rows FROM "finance_events";
ROLLBACK;
