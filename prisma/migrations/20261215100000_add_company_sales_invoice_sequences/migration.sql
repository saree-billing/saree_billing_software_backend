-- Separate, server-generated four-digit invoice series for each company POS screen.
INSERT INTO "sequence_counters" ("uuid", "key", "nextValue", "row_created_time", "row_updated_time")
VALUES
  (gen_random_uuid(), 'SALES_INVOICE_SP_ARUL_BAALAJI', 1, now(), now()),
  (gen_random_uuid(), 'SALES_INVOICE_SRI_LAXMI', 1, now(), now())
ON CONFLICT ("key") DO NOTHING;
