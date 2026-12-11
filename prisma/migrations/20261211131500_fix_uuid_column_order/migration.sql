-- Owner correction follow-up: `uuid` must be the first physical column on every
-- table. These two tables originally had text primary keys, so their uuid
-- column was appended at the end. Rebuild them with the owner-requested order,
-- copying all existing rows (no data reset, no other schema touched).

CREATE TABLE "business_profiles_new" (
    "uuid" UUID NOT NULL,
    "profileKey" TEXT NOT NULL DEFAULT 'DEFAULT',
    "businessName" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "officePhone" TEXT NOT NULL,
    "gstin" TEXT NOT NULL,
    "logoUrl" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "ifscCode" TEXT NOT NULL,
    "row_created_user" UUID,
    "row_created_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "row_updated_user" UUID,
    "row_updated_time" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "business_profiles_new_pkey" PRIMARY KEY ("uuid")
);

INSERT INTO "business_profiles_new" (
    "uuid", "profileKey", "businessName", "address", "mobile", "officePhone", "gstin",
    "logoUrl", "bankName", "accountName", "accountNumber", "ifscCode",
    "row_created_user", "row_created_time", "row_updated_user", "row_updated_time"
)
SELECT
    "uuid", "profileKey", "businessName", "address", "mobile", "officePhone", "gstin",
    "logoUrl", "bankName", "accountName", "accountNumber", "ifscCode",
    "row_created_user", "row_created_time", "row_updated_user", "row_updated_time"
FROM "business_profiles";

DROP TABLE "business_profiles";
ALTER TABLE "business_profiles_new" RENAME TO "business_profiles";
ALTER TABLE "business_profiles" RENAME CONSTRAINT "business_profiles_new_pkey" TO "business_profiles_pkey";
CREATE UNIQUE INDEX "business_profiles_profileKey_key" ON "business_profiles"("profileKey");
ALTER TABLE "business_profiles" ADD CONSTRAINT "business_profiles_row_created_user_fkey" FOREIGN KEY ("row_created_user") REFERENCES "admin_users"("uuid") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "business_profiles" ADD CONSTRAINT "business_profiles_row_updated_user_fkey" FOREIGN KEY ("row_updated_user") REFERENCES "admin_users"("uuid") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "sequence_counters_new" (
    "uuid" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "nextValue" BIGINT NOT NULL,
    "row_created_user" UUID,
    "row_created_time" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "row_updated_user" UUID,
    "row_updated_time" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sequence_counters_new_pkey" PRIMARY KEY ("uuid")
);

INSERT INTO "sequence_counters_new" (
    "uuid", "key", "nextValue",
    "row_created_user", "row_created_time", "row_updated_user", "row_updated_time"
)
SELECT
    "uuid", "key", "nextValue",
    "row_created_user", "row_created_time", "row_updated_user", "row_updated_time"
FROM "sequence_counters";

DROP TABLE "sequence_counters";
ALTER TABLE "sequence_counters_new" RENAME TO "sequence_counters";
ALTER TABLE "sequence_counters" RENAME CONSTRAINT "sequence_counters_new_pkey" TO "sequence_counters_pkey";
CREATE UNIQUE INDEX "sequence_counters_key_key" ON "sequence_counters"("key");
ALTER TABLE "sequence_counters" ADD CONSTRAINT "sequence_counters_row_created_user_fkey" FOREIGN KEY ("row_created_user") REFERENCES "admin_users"("uuid") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sequence_counters" ADD CONSTRAINT "sequence_counters_row_updated_user_fkey" FOREIGN KEY ("row_updated_user") REFERENCES "admin_users"("uuid") ON DELETE SET NULL ON UPDATE CASCADE;
