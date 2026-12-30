import type { Prisma } from "../generated/prisma/client.js";
import { internalError } from "./errors.js";

export type SequenceKey =
  | "WEAVER"
  | "INVENTORY"
  | "INVOICE_ACCOUNT_1"
  | "INVOICE_ACCOUNT_2"
  | "SAREE_SI"
  | "SALES_INVOICE_SP_ARUL_BAALAJI"
  | "SALES_INVOICE_SRI_LAXMI"
  | "THIRD_PARTY_SI"
  | "THIRD_PARTY_BILL_SP_ARUL_BAALAJI"
  | "THIRD_PARTY_BILL_SRI_LAXMI";

/**
 * Atomically reserves a contiguous range of values inside a transaction.
 * The seeded counters hold the next value to allocate (WEAVER=0, INVENTORY=0,
 * invoice counters=1, SAREE_SI=1), so the allocated range starts at
 * `nextValue - count`.
 */
export async function allocateSequenceRange(
  tx: Prisma.TransactionClient,
  key: SequenceKey,
  count: number,
  actorId: string,
): Promise<number> {
  if (!Number.isInteger(count) || count < 1) throw internalError();

  try {
    const counter = await tx.sequenceCounter.update({
      where: { key },
      data: { nextValue: { increment: count }, rowUpdatedUserId: actorId },
      select: { nextValue: true },
    });

    return Number(counter.nextValue) - count;
  } catch {
    throw internalError();
  }
}

export async function allocateSequence(
  tx: Prisma.TransactionClient,
  key: SequenceKey,
  actorId: string,
): Promise<number> {
  return allocateSequenceRange(tx, key, 1, actorId);
}

export function formatDisplayId(prefix: "W" | "S", index: number): string {
  return `${prefix}${String(index).padStart(2, "0")}`;
}

/** Saree codes are four-digit, zero-padded sequential numbers starting at 0001. */
export function formatSareeSiCode(index: number): string {
  return String(index).padStart(4, "0");
}
