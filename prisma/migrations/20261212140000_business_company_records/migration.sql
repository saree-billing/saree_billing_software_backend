CREATE TYPE "BusinessUnit" AS ENUM ('SP_ARUL_BAALAJI_SILKS', 'SRI_LAXMI_TRADERS');
CREATE TYPE "BusinessRecordKind" AS ENUM ('RAW_MATERIAL_PURCHASE', 'THIRD_PARTY_PURCHASE', 'WEAVER_SAREES', 'SALES_ENTRY', 'RETURN_CREDIT_DEBIT_NOTE', 'STOCK_BARCODE');

CREATE TABLE "business_records" (
  "uuid" UUID NOT NULL DEFAULT gen_random_uuid(),
  "company" "BusinessUnit" NOT NULL,
  "kind" "BusinessRecordKind" NOT NULL,
  "record_date" DATE NOT NULL,
  "values" JSONB NOT NULL,
  "row_created_user" UUID,
  "row_created_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "row_updated_user" UUID,
  "row_updated_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "business_records_pkey" PRIMARY KEY ("uuid")
);

CREATE INDEX "business_records_company_kind_record_date_idx"
  ON "business_records"("company", "kind", "record_date");
