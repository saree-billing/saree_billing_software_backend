import { prisma } from "./prisma.js";

const valuesOf = (value: unknown): Record<string, string> =>
  typeof value === "object" && value !== null ? (value as Record<string, string>) : {};

export type SaleRecordRef = { uuid: string; values: unknown };

/**
 * Returns the sale record ids that have a separate return document.
 *
 * Original sales entries are immutable. Return history lives only in
 * RETURN_CREDIT_DEBIT_NOTE records, so returned state is derived from those
 * records. Legacy originals that were stamped with `returned: "true"` are
 * still recognised by isSaleReturned().
 */
export async function returnedSaleIds(): Promise<Set<string>> {
  const returns = await prisma.businessRecord.findMany({
    where: { kind: "RETURN_CREDIT_DEBIT_NOTE" },
    select: { values: true },
  });
  const ids = new Set<string>();
  for (const record of returns) {
    const originalSaleId = valuesOf(record.values).originalSaleId?.trim();
    if (originalSaleId) ids.add(originalSaleId);
  }
  return ids;
}

export function isSaleReturned(sale: SaleRecordRef, returnedIds: ReadonlySet<string>): boolean {
  return returnedIds.has(sale.uuid) || valuesOf(sale.values).returned === "true";
}
