-- Requested data reset: clear existing weaver saree entries and restart codes at 0001.
DELETE FROM "saree_entries";

UPDATE "sequence_counters"
SET "nextValue" = 1,
    "row_updated_time" = now()
WHERE "key" = 'SAREE_SI';
