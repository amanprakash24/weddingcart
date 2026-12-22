-- Two more Patna areas with their own page (lib/home/areas.ts; app/venues/patna/rajeev-nagar, app/venues/patna/patliputra-colony).
-- Data only, nothing else changes. If the team already added either one on the Areas screen, it is left as it is.
INSERT INTO "areas" ("id", "city", "name", "slug", "aliases", "status", "updatedAt") VALUES
  (gen_random_uuid()::text, 'patna', 'Rajeev Nagar', 'rajeev-nagar', ARRAY['Rajiv Nagar']::TEXT[], 'ACTIVE', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'patna', 'Patliputra Colony', 'patliputra-colony', ARRAY['Patliputra']::TEXT[], 'ACTIVE', CURRENT_TIMESTAMP)
ON CONFLICT ("city", "slug") DO NOTHING;
