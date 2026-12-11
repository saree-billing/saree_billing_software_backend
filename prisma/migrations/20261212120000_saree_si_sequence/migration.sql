-- SI code counter for weaver saree entries. The first allocated code is S-0002500.
INSERT INTO "sequence_counters" ("uuid", "key", "nextValue", "row_updated_time")
VALUES (gen_random_uuid(), 'SAREE_SI', 2501, now())
ON CONFLICT ("key") DO NOTHING;
