-- Rollback for 20261214120000_areas_rajeev_nagar_patliputra: removes the two areas only if no listing or registration uses them.
DELETE FROM "areas" a
WHERE a."city" = 'patna' AND a."slug" IN ('rajeev-nagar', 'patliputra-colony')
  AND NOT EXISTS (SELECT 1 FROM "vendors" v WHERE v."areaId" = a."id")
  AND NOT EXISTS (SELECT 1 FROM "vendor_applications" va WHERE va."areaId" = a."id")
  AND NOT EXISTS (SELECT 1 FROM "areas" m WHERE m."mergedIntoId" = a."id");
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261214120000_areas_rajeev_nagar_patliputra';
