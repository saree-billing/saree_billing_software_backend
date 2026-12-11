-- Audit columns for every table (owner schema change request).
-- Applied after 20261211120000_init. Does not reset or touch other schemas.

-- AdminUser
ALTER TABLE "admin_users"
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "updatedById" UUID,
    ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(6),
    ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(6);

-- Weaver
ALTER TABLE "weavers"
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "updatedById" UUID,
    ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(6),
    ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(6);

-- InventoryItem
ALTER TABLE "inventory_items"
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "updatedById" UUID,
    ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(6),
    ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(6);

-- BillingAccount
ALTER TABLE "billing_accounts"
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "updatedById" UUID,
    ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(6),
    ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(6);

-- Bill
ALTER TABLE "bills"
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "updatedById" UUID,
    ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(6),
    ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(6);

-- BillItem (previously had no timestamps; backfill before enforcing NOT NULL)
ALTER TABLE "bill_items"
    ADD COLUMN     "createdAt" TIMESTAMPTZ(6),
    ADD COLUMN     "updatedAt" TIMESTAMPTZ(6),
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "updatedById" UUID;

UPDATE "bill_items" SET "createdAt" = CURRENT_TIMESTAMP WHERE "createdAt" IS NULL;
UPDATE "bill_items" SET "updatedAt" = COALESCE("createdAt", CURRENT_TIMESTAMP) WHERE "updatedAt" IS NULL;

ALTER TABLE "bill_items"
    ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP,
    ALTER COLUMN "createdAt" SET NOT NULL,
    ALTER COLUMN "updatedAt" SET NOT NULL;

-- BusinessProfile: replace the text singleton id with a UUID id, keep the
-- stable singleton lookup in a new unique "profileKey" column.
ALTER TABLE "business_profiles"
    DROP CONSTRAINT "business_profiles_pkey",
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "updatedById" UUID,
    ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(6),
    ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(6);

ALTER TABLE "business_profiles" RENAME COLUMN "id" TO "profileKey";
ALTER TABLE "business_profiles" ADD COLUMN "id" UUID;
UPDATE "business_profiles" SET "id" = gen_random_uuid() WHERE "id" IS NULL;
ALTER TABLE "business_profiles" ALTER COLUMN "id" SET NOT NULL;
ALTER TABLE "business_profiles" ADD CONSTRAINT "business_profiles_pkey" PRIMARY KEY ("id");
ALTER TABLE "business_profiles" ALTER COLUMN "profileKey" SET DEFAULT 'DEFAULT';
CREATE UNIQUE INDEX "business_profiles_profileKey_key" ON "business_profiles"("profileKey");

-- SequenceCounter: UUID primary key plus the existing key remains unique.
ALTER TABLE "sequence_counters" DROP CONSTRAINT "sequence_counters_pkey";
ALTER TABLE "sequence_counters"
    ADD COLUMN     "createdById" UUID,
    ADD COLUMN     "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN     "updatedById" UUID,
    ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(6);

ALTER TABLE "sequence_counters" ADD COLUMN "id" UUID;
UPDATE "sequence_counters" SET "id" = gen_random_uuid() WHERE "id" IS NULL;
ALTER TABLE "sequence_counters" ALTER COLUMN "id" SET NOT NULL;
ALTER TABLE "sequence_counters" ADD CONSTRAINT "sequence_counters_pkey" PRIMARY KEY ("id");
CREATE UNIQUE INDEX "sequence_counters_key_key" ON "sequence_counters"("key");

-- AddForeignKey
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "weavers" ADD CONSTRAINT "weavers_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "weavers" ADD CONSTRAINT "weavers_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bills" ADD CONSTRAINT "bills_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bills" ADD CONSTRAINT "bills_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bill_items" ADD CONSTRAINT "bill_items_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bill_items" ADD CONSTRAINT "bill_items_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "business_profiles" ADD CONSTRAINT "business_profiles_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "business_profiles" ADD CONSTRAINT "business_profiles_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sequence_counters" ADD CONSTRAINT "sequence_counters_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "sequence_counters" ADD CONSTRAINT "sequence_counters_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
