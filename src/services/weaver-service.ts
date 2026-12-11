import type { Prisma } from "../generated/prisma/client.js";
import { notFound } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { allocateSequence, formatDisplayId } from "../lib/sequences.js";

export type WeaverListParams = {
  status: "active" | "archived" | "all";
  search: string;
  page: number;
  pageSize: number;
};

export async function listWeavers(params: WeaverListParams) {
  const where: Prisma.WeaverWhereInput = {};

  if (params.status !== "all") {
    where.status = params.status === "active" ? "ACTIVE" : "ARCHIVED";
  }

  if (params.search) {
    where.OR = [
      { displayId: { contains: params.search, mode: "insensitive" } },
      { name: { contains: params.search, mode: "insensitive" } },
    ];
  }

  const [total, weavers] = await Promise.all([
    prisma.weaver.count({ where }),
    prisma.weaver.findMany({
      where,
      orderBy: { sequenceNumber: "asc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
  ]);

  return { total, weavers };
}

export async function getWeaverById(id: string) {
  const weaver = await prisma.weaver.findUnique({ where: { uuid: id } });

  if (!weaver) {
    throw notFound("Weaver not found.");
  }

  return weaver;
}

type WeaverInput = { name: string; details?: Record<string, string>; advances?: Array<{ id: string; date: string; amount: string; description: string }> };

export async function createWeaver(input: WeaverInput, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const sequence = await allocateSequence(tx, "WEAVER", actorId);

    return tx.weaver.create({
      data: {
        displayId: formatDisplayId("W", sequence),
        sequenceNumber: sequence,
        ...input,
        rowCreatedUserId: actorId,
        rowUpdatedUserId: actorId,
      },
    });
  });
}

export async function renameWeaver(id: string, input: WeaverInput, actorId: string) {
  const existing = await prisma.weaver.findUnique({ where: { uuid: id }, select: { uuid: true } });

  if (!existing) {
    throw notFound("Weaver not found.");
  }

  return prisma.weaver.update({
    where: { uuid: id },
    data: { ...input, rowUpdatedUserId: actorId },
  });
}

export async function archiveWeaver(id: string, actorId: string) {
  const existing = await prisma.weaver.findUnique({ where: { uuid: id } });

  if (!existing) {
    throw notFound("Weaver not found.");
  }

  if (existing.status === "ARCHIVED") {
    return existing;
  }

  return prisma.weaver.update({
    where: { uuid: id },
    data: { status: "ARCHIVED", rowUpdatedUserId: actorId },
  });
}
