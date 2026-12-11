-- Align the bills account-history index name with the mapped audit column name
-- Prisma expects after the rename_audit_columns migration.
ALTER INDEX "bills_billingAccountId_rowCreatedTime_idx"
    RENAME TO "bills_billingAccountId_row_created_time_idx";
