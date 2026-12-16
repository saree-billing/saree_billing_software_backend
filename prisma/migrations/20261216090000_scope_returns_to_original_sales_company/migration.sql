-- Returns belong to the company that issued the original sales invoice.
UPDATE "business_records"
SET "company" = CASE
  WHEN "values"->>'originalCompany' = 'SP_ARUL_BAALAJI_SILKS' THEN 'SP_ARUL_BAALAJI_SILKS'::"BusinessUnit"
  WHEN "values"->>'originalCompany' = 'SRI_LAXMI_TRADERS' THEN 'SRI_LAXMI_TRADERS'::"BusinessUnit"
  ELSE "company"
END
WHERE "kind" = 'RETURN_CREDIT_DEBIT_NOTE';
