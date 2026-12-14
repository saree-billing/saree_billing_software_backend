import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getActorId } from "../middleware/auth.js";
import { notFound, validationError } from "../lib/errors.js";

const companySchema = z.enum(["sp-arul-baalaji-silks", "sri-laxmi-traders"]);
const kindSchema = z.enum(["raw-material-purchase", "third-party-purchase", "weaver-sarees", "sales-entry", "return-credit-debit-note", "stock-barcode"]);
const inputSchema = z.object({
  date: z.iso.date(),
  values: z.record(z.string().max(80), z.string().max(4000)),
});

const companyMap = {
  "sp-arul-baalaji-silks": "SP_ARUL_BAALAJI_SILKS",
  "sri-laxmi-traders": "SRI_LAXMI_TRADERS",
} as const;
const kindMap = {
  "raw-material-purchase": "RAW_MATERIAL_PURCHASE",
  "third-party-purchase": "THIRD_PARTY_PURCHASE",
  "weaver-sarees": "WEAVER_SAREES",
  "sales-entry": "SALES_ENTRY",
  "return-credit-debit-note": "RETURN_CREDIT_DEBIT_NOTE",
  "stock-barcode": "STOCK_BARCODE",
} as const;

function scope(params: Record<string, string | undefined>) {
  const company = companySchema.parse(params.company ?? "");
  const kind = kindSchema.parse(params.kind ?? "");
  return { company: companyMap[company], kind: kindMap[kind] };
}
function serialize(record: { uuid: string; recordDate: Date; values: unknown; rowCreatedTime: Date }) {
  return { id: record.uuid, date: record.recordDate.toISOString().slice(0, 10), values: record.values, createdAt: record.rowCreatedTime.toISOString() };
}
function recordValues(value: unknown): Record<string, string> { return typeof value === "object" && value !== null ? value as Record<string, string> : {}; }
async function validateSale(values: Record<string, string>, exceptId?: string) {
  const sareeCode = values.sareeCode?.trim() ?? "";
  if (!/^\d{4}$/.test(sareeCode)) throw validationError([{ field: "sareeCode", message: "Select a valid four-digit Saree Code." }]);
  const entries = await prisma.sareeEntry.findMany({ select: { lines: true } });
  if (!entries.some((entry) => (entry.lines as Array<Record<string, unknown>>).some((line) => line.siCode === sareeCode))) throw validationError([{ field: "sareeCode", message: "This Saree Code is not available in Saree Entry." }]);
  const sales = await prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY", ...(exceptId ? { NOT: { uuid: exceptId } } : {}) }, select: { values: true } });
  if (sales.some((sale) => recordValues(sale.values).sareeCode === sareeCode)) throw validationError([{ field: "sareeCode", message: "This saree has already been billed." }]);
}

export const businessRecordsRouter = Router();

businessRecordsRouter.get("/:company/:kind", async (req, res) => {
  const { company, kind } = scope(req.params);
  const from = typeof req.query.from === "string" ? req.query.from : undefined;
  const to = typeof req.query.to === "string" ? req.query.to : undefined;
  const records = await prisma.businessRecord.findMany({
    where: { company, kind, ...(from || to ? { recordDate: { ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to ? { lte: new Date(`${to}T00:00:00Z`) } : {}) } } : {}) },
    orderBy: { recordDate: "desc" },
  });
  res.json({ data: records.map(serialize) });
});

businessRecordsRouter.post("/:company/:kind", async (req, res) => {
  const { company, kind } = scope(req.params);
  const input = inputSchema.parse(req.body);
  if (kind === "SALES_ENTRY") await validateSale(input.values);
  const actor = getActorId(req);
  const record = await prisma.businessRecord.create({ data: { company, kind, recordDate: new Date(`${input.date}T00:00:00Z`), values: input.values, rowCreatedUserId: actor, rowUpdatedUserId: actor } });
  res.status(201).json({ data: serialize(record) });
});

businessRecordsRouter.patch("/:company/:kind/:id", async (req, res) => {
  const { company, kind } = scope(req.params);
  const input = inputSchema.parse(req.body);
  if (kind === "SALES_ENTRY") await validateSale(input.values, req.params.id);
  const actor = getActorId(req);
  const result = await prisma.businessRecord.updateMany({
    where: { uuid: req.params.id ?? "", company, kind },
    data: { recordDate: new Date(`${input.date}T00:00:00Z`), values: input.values, rowUpdatedUserId: actor },
  });
  if (!result.count) throw notFound("Business record not found.");
  const record = await prisma.businessRecord.findUniqueOrThrow({ where: { uuid: req.params.id ?? "" } });
  res.json({ data: serialize(record) });
});

businessRecordsRouter.delete("/:company/:kind/:id", async (req, res) => {
  const { company, kind } = scope(req.params);
  const deleted = await prisma.businessRecord.deleteMany({ where: { uuid: req.params.id ?? "", company, kind } });
  if (!deleted.count) throw notFound("Business record not found.");
  res.status(204).end();
});
