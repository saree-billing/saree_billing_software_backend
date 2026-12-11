-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('ISSUED');

-- CreateEnum
CREATE TYPE "TaxMode" AS ENUM ('INTRA', 'INTER', 'NONE');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "weavers" (
    "id" UUID NOT NULL,
    "displayId" TEXT NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "weavers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_items" (
    "id" UUID NOT NULL,
    "displayId" TEXT NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "hsnCode" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "weaverId" UUID NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_accounts" (
    "id" UUID NOT NULL,
    "accountCode" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "isConfigured" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bills" (
    "id" UUID NOT NULL,
    "billingAccountId" UUID NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "invoiceDate" DATE NOT NULL,
    "invoiceType" TEXT NOT NULL DEFAULT 'Credit',
    "status" "BillStatus" NOT NULL DEFAULT 'ISSUED',
    "taxMode" "TaxMode" NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "receiverName" TEXT NOT NULL,
    "receiverAddress" TEXT NOT NULL,
    "receiverMobile" TEXT NOT NULL DEFAULT '',
    "receiverGstin" TEXT NOT NULL DEFAULT '',
    "receiverStateCode" TEXT NOT NULL DEFAULT '',
    "sellerBusinessName" TEXT NOT NULL,
    "sellerAddress" TEXT NOT NULL,
    "sellerMobile" TEXT NOT NULL,
    "sellerOfficePhone" TEXT NOT NULL,
    "sellerGstin" TEXT NOT NULL,
    "sellerLogoUrl" TEXT NOT NULL,
    "sellerBankName" TEXT NOT NULL,
    "sellerAccountName" TEXT NOT NULL,
    "sellerAccountNumber" TEXT NOT NULL,
    "sellerIfscCode" TEXT NOT NULL,
    "totalQuantity" DECIMAL(12,2) NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "discountPercent" DECIMAL(5,2) NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL,
    "taxableAmount" DECIMAL(12,2) NOT NULL,
    "cgstRate" DECIMAL(5,2) NOT NULL,
    "cgstAmount" DECIMAL(12,2) NOT NULL,
    "sgstRate" DECIMAL(5,2) NOT NULL,
    "sgstAmount" DECIMAL(12,2) NOT NULL,
    "igstRate" DECIMAL(5,2) NOT NULL,
    "igstAmount" DECIMAL(12,2) NOT NULL,
    "totalAfterTax" DECIMAL(12,2) NOT NULL,
    "amountInWords" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_items" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "inventoryItemId" UUID,
    "lineNumber" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "itemName" TEXT NOT NULL DEFAULT '',
    "hsnCode" TEXT NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "rate" DECIMAL(12,2) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "bill_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_profiles" (
    "id" TEXT NOT NULL,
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
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sequence_counters" (
    "key" TEXT NOT NULL,
    "nextValue" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sequence_counters_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_username_key" ON "admin_users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "weavers_displayId_key" ON "weavers"("displayId");

-- CreateIndex
CREATE UNIQUE INDEX "weavers_sequenceNumber_key" ON "weavers"("sequenceNumber");

-- CreateIndex
CREATE INDEX "weavers_status_idx" ON "weavers"("status");

-- CreateIndex
CREATE INDEX "weavers_name_idx" ON "weavers"("name");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_items_displayId_key" ON "inventory_items"("displayId");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_items_sequenceNumber_key" ON "inventory_items"("sequenceNumber");

-- CreateIndex
CREATE INDEX "inventory_items_status_idx" ON "inventory_items"("status");

-- CreateIndex
CREATE INDEX "inventory_items_weaverId_idx" ON "inventory_items"("weaverId");

-- CreateIndex
CREATE INDEX "inventory_items_name_idx" ON "inventory_items"("name");

-- CreateIndex
CREATE INDEX "inventory_items_hsnCode_idx" ON "inventory_items"("hsnCode");

-- CreateIndex
CREATE UNIQUE INDEX "billing_accounts_accountCode_key" ON "billing_accounts"("accountCode");

-- CreateIndex
CREATE UNIQUE INDEX "bills_idempotencyKey_key" ON "bills"("idempotencyKey");

-- CreateIndex
CREATE INDEX "bills_billingAccountId_createdAt_idx" ON "bills"("billingAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "bills_receiverName_idx" ON "bills"("receiverName");

-- CreateIndex
CREATE UNIQUE INDEX "bills_billingAccountId_invoiceNumber_key" ON "bills"("billingAccountId", "invoiceNumber");

-- CreateIndex
CREATE INDEX "bill_items_inventoryItemId_idx" ON "bill_items"("inventoryItemId");

-- CreateIndex
CREATE UNIQUE INDEX "bill_items_billId_lineNumber_key" ON "bill_items"("billId", "lineNumber");

-- AddForeignKey
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_weaverId_fkey" FOREIGN KEY ("weaverId") REFERENCES "weavers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_billingAccountId_fkey" FOREIGN KEY ("billingAccountId") REFERENCES "billing_accounts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bill_items" ADD CONSTRAINT "bill_items_billId_fkey" FOREIGN KEY ("billId") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bill_items" ADD CONSTRAINT "bill_items_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

