-- The first weaver saree SI code must be S-0002500. The original counter seed
-- stored 2501, so correct it only while no entries exist; never renumber data.
UPDATE "sequence_counters"
SET "nextValue" = 2500, "row_updated_time" = now()
WHERE "key" = 'SAREE_SI'
  AND NOT EXISTS (SELECT 1 FROM "saree_entries");
