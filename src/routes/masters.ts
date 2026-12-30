import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getActorId } from "../middleware/auth.js";
import { notFound, validationError } from "../lib/errors.js";
import { isUuid } from "../lib/ids.js";
import type { Prisma } from "../generated/prisma/client.js";

const kinds = { customer: "CUSTOMER", supplier: "SUPPLIER", "third-party": "THIRD_PARTY", "financial-year": "FINANCIAL_YEAR", brand: "BRAND", "purchase-item": "PURCHASE_ITEM" } as const;
const advance = z.object({ id: z.string().max(100), date: z.string().max(10), amount: z.string().max(32), description: z.string().max(1000) });
const inputSchema = z.object({
  values: z.record(z.string().max(50), z.string().max(2000)),
  advances: z.array(advance).max(100),
});

function validateInput(kind: (typeof kinds)[keyof typeof kinds], input: z.infer<typeof inputSchema>) {
  const required = kind === "FINANCIAL_YEAR" ? ["label", "startDate", "endDate"] : kind === "BRAND" ? ["name"] : kind === "PURCHASE_ITEM" ? ["name", "hsn", "gstRate"] : kind === "THIRD_PARTY" ? ["name", "openingBalance"] : ["name", "state", "gstin", "address", "stateCode", "openingBalance"];
  const missing = required.filter((key) => !input.values[key]?.trim());
  if (missing.length) throw validationError(missing.map((field) => ({ field, message: `${field} is required.` })));
  const mobile = input.values.mobile?.trim() ?? "";
  if (mobile && !/^(?:\d{10}|\+91\d{10}|\+[1-9]\d{5,14})$/.test(mobile)) throw validationError([{ field: "mobile", message: "Enter a valid international mobile number with country code." }]);
  if (kind === "FINANCIAL_YEAR") {
    const { startDate = "", endDate = "", isActive = "" } = input.values;
    if (!z.iso.date().safeParse(startDate).success) throw validationError([{ field: "startDate", message: "Enter a valid start date." }]);
    if (!z.iso.date().safeParse(endDate).success) throw validationError([{ field: "endDate", message: "Enter a valid end date." }]);
    if (startDate > endDate) throw validationError([{ field: "endDate", message: "End date must be on or after the start date." }]);
    if (!["true", "false"].includes(isActive)) throw validationError([{ field: "isActive", message: "Choose a valid active status." }]);
  } else if (kind === "PURCHASE_ITEM" && !/^\d{1,3}(\.\d{1,2})?$/.test(input.values.gstRate ?? "")) {
    throw validationError([{ field: "gstRate", message: "Enter a valid GST rate." }]);
  } else if (!["BRAND", "PURCHASE_ITEM"].includes(kind) && !/^-?\d{1,10}(\.\d{1,2})?$/.test(input.values.openingBalance ?? "")) {
    throw validationError([{ field: "openingBalance", message: "Enter a valid opening balance with up to two decimal places." }]);
  }
  for (const row of input.advances) {
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(row.amount) || (row.date && !z.iso.date().safeParse(row.date).success)) {
      throw validationError([{ field: "advances", message: "Enter valid advance dates and amounts." }]);
    }
  }
}

async function validateCatalog(kind: (typeof kinds)[keyof typeof kinds], values: Record<string, string>, exceptId?: string) {
  if (kind !== "BRAND" && kind !== "PURCHASE_ITEM") return;
  if (kind === "PURCHASE_ITEM" && values.brandId) {
    if (!isUuid(values.brandId) || !await prisma.masterRecord.findFirst({ where: { uuid: values.brandId, kind: "BRAND" } })) {
      throw validationError([{ field: "brandId", message: "Select a valid purchase brand." }]);
    }
  }
  const name = values.name?.trim().toLowerCase() ?? "";
  const existing = await prisma.masterRecord.findMany({ where: { kind, ...(exceptId ? { uuid: { not: exceptId } } : {}) }, select: { values: true } });
  if (existing.some((row) => {
    const current = row.values as Record<string, unknown>;
    if (current.name?.toString().trim().toLowerCase() !== name) return false;
    if (kind !== "PURCHASE_ITEM") return true;
    return (current.brandId ?? "") === (values.brandId ?? "")
      && (current.hsn ?? "") === (values.hsn ?? "")
      && (current.gstRate ?? "") === (values.gstRate ?? "");
  })) {
    throw validationError([{ field: "name", message: `A ${kind === "BRAND" ? "brand" : "purchase item"} with this name already exists.` }]);
  }
}

function kindFor(raw: string) {
  const kind = kinds[raw as keyof typeof kinds];
  if (!kind) throw notFound("Master not found.");
  return kind;
}

function serialize(row: { uuid: string; values: unknown; advances: unknown }) {
  return { id: row.uuid, values: row.values, advances: row.advances };
}

async function deactivateYears(tx: Prisma.TransactionClient, actor: string, exceptId?: string) {
  const active = await tx.masterRecord.findMany({ where: { kind: "FINANCIAL_YEAR", values: { path: ["isActive"], equals: "true" }, ...(exceptId ? { uuid: { not: exceptId } } : {}) } });
  for (const record of active) {
    const values = z.record(z.string(), z.string()).parse(record.values);
    await tx.masterRecord.update({ where: { uuid: record.uuid }, data: { values: { ...values, isActive: "false" }, rowUpdatedUserId: actor } });
  }
}

export const mastersRouter = Router();

mastersRouter.get("/:kind", async (req, res) => {
  const kind = kindFor(req.params.kind ?? "");
  const records = await prisma.masterRecord.findMany({ where: { kind }, orderBy: { rowCreatedTime: "asc" } });
  res.json({ data: records.map(serialize) });
});

mastersRouter.post("/:kind", async (req, res) => {
  const kind = kindFor(req.params.kind ?? "");
  const input = inputSchema.parse(req.body);
  validateInput(kind, input);
  await validateCatalog(kind, input.values);
  const actor = getActorId(req);
  const record = await prisma.$transaction(async (tx) => {
    if (kind === "FINANCIAL_YEAR" && input.values.isActive === "true") {
      await deactivateYears(tx, actor);
    }
    return tx.masterRecord.create({ data: { kind, ...input, rowCreatedUserId: actor, rowUpdatedUserId: actor } });
  });
  res.status(201).json({ data: serialize(record) });
});

mastersRouter.patch("/:kind/:id", async (req, res) => {
  const kind = kindFor(req.params.kind ?? "");
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Master record not found.");
  const input = inputSchema.parse(req.body);
  validateInput(kind, input);
  await validateCatalog(kind, input.values, id);
  const actor = getActorId(req);
  const record = await prisma.$transaction(async (tx) => {
    const existing = await tx.masterRecord.findFirst({ where: { uuid: id, kind } });
    if (!existing) throw notFound("Master record not found.");
    if (kind === "FINANCIAL_YEAR" && input.values.isActive === "true") {
      await deactivateYears(tx, actor, id);
    }
    return tx.masterRecord.update({ where: { uuid: id }, data: { ...input, rowUpdatedUserId: actor } });
  });
  res.json({ data: serialize(record) });
});

mastersRouter.delete("/:kind/:id", async (req, res) => {
  const kind = kindFor(req.params.kind ?? "");
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Master record not found.");
  if (kind === "BRAND") {
    const item = await prisma.masterRecord.findFirst({ where: { kind: "PURCHASE_ITEM", values: { path: ["brandId"], equals: id } } });
    if (item) throw validationError([{ field: "id", message: "This brand is used by purchase items. Remove or reassign those items first." }]);
  }
  if (kind === "PURCHASE_ITEM") {
    const purchases = await prisma.businessRecord.findMany({ where: { kind: "THIRD_PARTY_PURCHASE" }, select: { values: true } });
    const used = purchases.some((record) => {
      const values = record.values as Record<string, unknown>;
      try { return (JSON.parse(String(values.lines ?? "[]")) as Array<Record<string, unknown>>).some((line) => line.itemId === id); } catch { return false; }
    });
    if (used) throw validationError([{ field: "id", message: "This item is used by saved purchases and cannot be deleted." }]);
  }
  const result = await prisma.masterRecord.deleteMany({ where: { uuid: id, kind } });
  if (!result.count) throw notFound("Master record not found.");
  res.status(204).end();
});
