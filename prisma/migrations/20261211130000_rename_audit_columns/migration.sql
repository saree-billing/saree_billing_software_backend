-- Owner correction: exact audit column names and UUID primary key field `uuid`.
-- Applied after 20261211123000_add_audit_columns. No schema reset.

-- Rename primary keys to `uuid`
ALTER TABLE "admin_users" RENAME COLUMN "id" TO "uuid";
ALTER TABLE "weavers" RENAME COLUMN "id" TO "uuid";
ALTER TABLE "inventory_items" RENAME COLUMN "id" TO "uuid";
ALTER TABLE "billing_accounts" RENAME COLUMN "id" TO "uuid";
ALTER TABLE "bills" RENAME COLUMN "id" TO "uuid";
ALTER TABLE "bill_items" RENAME COLUMN "id" TO "uuid";
ALTER TABLE "business_profiles" RENAME COLUMN "id" TO "uuid";
ALTER TABLE "sequence_counters" RENAME COLUMN "id" TO "uuid";

-- Rename audit columns
ALTER TABLE "admin_users" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "admin_users" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "admin_users" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "admin_users" RENAME COLUMN "updatedAt" TO "row_updated_time";

ALTER TABLE "weavers" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "weavers" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "weavers" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "weavers" RENAME COLUMN "updatedAt" TO "row_updated_time";

ALTER TABLE "inventory_items" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "inventory_items" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "inventory_items" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "inventory_items" RENAME COLUMN "updatedAt" TO "row_updated_time";

ALTER TABLE "billing_accounts" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "billing_accounts" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "billing_accounts" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "billing_accounts" RENAME COLUMN "updatedAt" TO "row_updated_time";

ALTER TABLE "bills" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "bills" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "bills" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "bills" RENAME COLUMN "updatedAt" TO "row_updated_time";

ALTER TABLE "bill_items" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "bill_items" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "bill_items" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "bill_items" RENAME COLUMN "updatedAt" TO "row_updated_time";

ALTER TABLE "business_profiles" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "business_profiles" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "business_profiles" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "business_profiles" RENAME COLUMN "updatedAt" TO "row_updated_time";

ALTER TABLE "sequence_counters" RENAME COLUMN "createdById" TO "row_created_user";
ALTER TABLE "sequence_counters" RENAME COLUMN "createdAt" TO "row_created_time";
ALTER TABLE "sequence_counters" RENAME COLUMN "updatedById" TO "row_updated_user";
ALTER TABLE "sequence_counters" RENAME COLUMN "updatedAt" TO "row_updated_time";

-- Rename audit foreign-key constraints to the Prisma-expected names
ALTER TABLE "admin_users" RENAME CONSTRAINT "admin_users_createdById_fkey" TO "admin_users_row_created_user_fkey";
ALTER TABLE "admin_users" RENAME CONSTRAINT "admin_users_updatedById_fkey" TO "admin_users_row_updated_user_fkey";
ALTER TABLE "weavers" RENAME CONSTRAINT "weavers_createdById_fkey" TO "weavers_row_created_user_fkey";
ALTER TABLE "weavers" RENAME CONSTRAINT "weavers_updatedById_fkey" TO "weavers_row_updated_user_fkey";
ALTER TABLE "inventory_items" RENAME CONSTRAINT "inventory_items_createdById_fkey" TO "inventory_items_row_created_user_fkey";
ALTER TABLE "inventory_items" RENAME CONSTRAINT "inventory_items_updatedById_fkey" TO "inventory_items_row_updated_user_fkey";
ALTER TABLE "billing_accounts" RENAME CONSTRAINT "billing_accounts_createdById_fkey" TO "billing_accounts_row_created_user_fkey";
ALTER TABLE "billing_accounts" RENAME CONSTRAINT "billing_accounts_updatedById_fkey" TO "billing_accounts_row_updated_user_fkey";
ALTER TABLE "bills" RENAME CONSTRAINT "bills_createdById_fkey" TO "bills_row_created_user_fkey";
ALTER TABLE "bills" RENAME CONSTRAINT "bills_updatedById_fkey" TO "bills_row_updated_user_fkey";
ALTER TABLE "bill_items" RENAME CONSTRAINT "bill_items_createdById_fkey" TO "bill_items_row_created_user_fkey";
ALTER TABLE "bill_items" RENAME CONSTRAINT "bill_items_updatedById_fkey" TO "bill_items_row_updated_user_fkey";
ALTER TABLE "business_profiles" RENAME CONSTRAINT "business_profiles_createdById_fkey" TO "business_profiles_row_created_user_fkey";
ALTER TABLE "business_profiles" RENAME CONSTRAINT "business_profiles_updatedById_fkey" TO "business_profiles_row_updated_user_fkey";
ALTER TABLE "sequence_counters" RENAME CONSTRAINT "sequence_counters_createdById_fkey" TO "sequence_counters_row_created_user_fkey";
ALTER TABLE "sequence_counters" RENAME CONSTRAINT "sequence_counters_updatedById_fkey" TO "sequence_counters_row_updated_user_fkey";

-- Rename the account-history index to match the new audit timestamp column
ALTER INDEX "bills_billingAccountId_createdAt_idx" RENAME TO "bills_billingAccountId_rowCreatedTime_idx";
