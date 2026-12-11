import type { Prisma } from "../generated/prisma/client.js";
import { internalError } from "./errors.js";

export type SequenceKey = "WEAVER" | "INVENTORY" | "INVOICE_ACCOUNT_1" | "INVOICE_ACCOUNT_2";

/**
 * Atomically reserves the next value of a counter inside a transaction.
 * The seeded counters hold the next value to allocate (WEAVER=0, INVENTORY=0,
 * invoice counters=1), so the allocated value is always `nextValue - 1`.
 */
export async function allocateSequence(
  tx: Prisma.TransactionClient,
  key: SequenceKey,
  actorId: string,
): Promise<number> {
  try {
    const counter = await tx.sequenceCounter.update({
      where: { key },
      data: { nextValue: { increment: 1 }, rowUpdatedUserId: actorId },
      select: { nextValue: true },
    });

    return Number(counter.nextValue - 1n);
  } catch {
    throw internalError();
  }
}

export function formatDisplayId(prefix: "W" | "S", index: number): string {
  return `${prefix}${String(index).padStart(2, "0")}`;
}
