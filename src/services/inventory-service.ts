import type { Prisma } from "../generated/prisma/client.js";
import { notFound, validationError } from "../lib/errors.js";
import type { DecimalValue } from "../lib/money.js";
import { prisma } from "../lib/prisma.js";
import { allocateSequence, formatDisplayId } from "../lib/sequences.js";

export type InventoryListParams = {
  status: "active" | "archived" | "all";
  search: string;
  page: number;
  pageSize: number;
};

export async function listInventory(params: InventoryListParams) {
  const where: Prisma.InventoryItemWhereInput = {};

  if (params.status !== "all") {
    where.status = params.status === "active" ? "ACTIVE" : "ARCHIVED";
  }

  if (params.search) {
    where.OR = [
      { displayId: { contains: params.search, mode: "insensitive" } },
      { name: { contains: params.search, mode: "insensitive" } },
      { hsnCode: { contains: params.search, mode: "insensitive" } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.inventoryItem.count({ where }),
    prisma.inventoryItem.findMany({
      where,
      include: { weaver: true },
      orderBy: { sequenceNumber: "asc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
  ]);

  return { total, items };
}

export async function getInventoryById(id: string) {
  const item = await prisma.inventoryItem.findUnique({
    where: { uuid: id },
    include: { weaver: true },
  });

  if (!item) {
    throw notFound("Inventory item not found.");
  }

  return item;
}

export type CreateInventoryInput = {
  name: string;
  hsnCode: string;
  amount: DecimalValue;
  weaverId: string;
};

export async function createInventoryItem(input: CreateInventoryInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const weaver = await tx.weaver.findUnique({
      where: { uuid: input.weaverId },
      select: { uuid: true, status: true },
    });

    if (!weaver || weaver.status !== "ACTIVE") {
      throw validationError([
        { field: "weaverId", message: "Select an active weaver." },
      ]);
    }

    const sequence = await allocateSequence(tx, "INVENTORY", actorId);

    return tx.inventoryItem.create({
      data: {
        displayId: formatDisplayId("S", sequence),
        sequenceNumber: sequence,
        name: input.name,
        hsnCode: input.hsnCode,
        amount: input.amount,
        weaverId: weaver.uuid,
        rowCreatedUserId: actorId,
        rowUpdatedUserId: actorId,
      },
      include: { weaver: true },
    });
  });
}
