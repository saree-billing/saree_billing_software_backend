CREATE TYPE "MasterKind" AS ENUM ('CUSTOMER', 'SUPPLIER', 'THIRD_PARTY', 'FINANCIAL_YEAR');

CREATE TABLE "master_records" (
    "uuid" UUID NOT NULL,
    "kind" "MasterKind" NOT NULL,
    "values" JSONB NOT NULL,
    "advances" JSONB NOT NULL DEFAULT '[]',
    "row_created_user" UUID,
    "row_created_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "row_updated_user" UUID,
    "row_updated_time" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "master_records_pkey" PRIMARY KEY ("uuid")
);
CREATE INDEX "master_records_kind_idx" ON "master_records"("kind");
CREATE UNIQUE INDEX "master_records_one_active_year" ON "master_records" ("kind")
WHERE "kind" = 'FINANCIAL_YEAR' AND "values"->>'isActive' = 'true';

ALTER TABLE "weavers" ADD COLUMN "details" JSONB NOT NULL DEFAULT '{}', ADD COLUMN "advances" JSONB NOT NULL DEFAULT '[]';

CREATE TABLE "saree_entries" (
    "uuid" UUID NOT NULL,
    "weaverId" UUID NOT NULL,
    "entryDate" DATE NOT NULL,
    "lines" JSONB NOT NULL,
    "row_created_user" UUID,
    "row_created_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "row_updated_user" UUID,
    "row_updated_time" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "saree_entries_pkey" PRIMARY KEY ("uuid"),
    CONSTRAINT "saree_entries_weaverId_fkey" FOREIGN KEY ("weaverId") REFERENCES "weavers"("uuid") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "saree_entries_weaverId_idx" ON "saree_entries"("weaverId");
CREATE INDEX "saree_entries_entryDate_idx" ON "saree_entries"("entryDate");
