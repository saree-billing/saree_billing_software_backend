INSERT INTO "sequence_counters" ("uuid", "key", "nextValue", "row_updated_time")
VALUES (gen_random_uuid(), 'THIRD_PARTY_SI', 1, now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "sequence_counters" ("uuid", "key", "nextValue", "row_updated_time")
SELECT gen_random_uuid(), 'THIRD_PARTY_BILL_SP_ARUL_BAALAJI',
  COALESCE(MAX(NULLIF(substring("values"->>'billNo' from '^TPB-([0-9]+)$'), '')::bigint), 0) + 1, now()
FROM "business_records"
WHERE "company" = 'SP_ARUL_BAALAJI_SILKS' AND "kind" = 'THIRD_PARTY_PURCHASE'
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "sequence_counters" ("uuid", "key", "nextValue", "row_updated_time")
SELECT gen_random_uuid(), 'THIRD_PARTY_BILL_SRI_LAXMI',
  COALESCE(MAX(NULLIF(substring("values"->>'billNo' from '^TPB-([0-9]+)$'), '')::bigint), 0) + 1, now()
FROM "business_records"
WHERE "company" = 'SRI_LAXMI_TRADERS' AND "kind" = 'THIRD_PARTY_PURCHASE'
ON CONFLICT ("key") DO NOTHING;
