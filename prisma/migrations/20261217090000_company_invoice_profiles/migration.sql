CREATE TABLE "company_invoice_profiles" (
  "uuid" UUID NOT NULL DEFAULT gen_random_uuid(),
  "company" "BusinessUnit" NOT NULL,
  "values" JSONB NOT NULL DEFAULT '{}',
  "row_created_user" UUID,
  "row_created_time" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "row_updated_user" UUID,
  "row_updated_time" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "company_invoice_profiles_pkey" PRIMARY KEY ("uuid"),
  CONSTRAINT "company_invoice_profiles_company_key" UNIQUE ("company")
);
