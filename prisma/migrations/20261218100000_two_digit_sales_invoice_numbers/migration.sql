-- Display company sales invoice numbers with two digits up to 09, then naturally from 10 onward.
-- Existing records are normalised too, so reports, inventory and return lookups stay consistent.
UPDATE "business_records"
SET "values" = jsonb_set(
  "values",
  '{invoiceNo}',
  to_jsonb(lpad(("values"->>'invoiceNo')::integer::text, greatest(2, length(("values"->>'invoiceNo')::integer::text)), '0')),
  true
)
WHERE "kind" IN ('SALES_ENTRY', 'RETURN_CREDIT_DEBIT_NOTE')
  AND "values" ? 'invoiceNo'
  AND ("values"->>'invoiceNo') ~ '^\d+$';
