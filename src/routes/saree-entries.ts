import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { isUuid } from "../lib/ids.js";
import { notFound, validationError } from "../lib/errors.js";
import { allocateSequenceRange, formatSareeSiCode } from "../lib/sequences.js";
import { isSaleReturned, returnedSaleIds } from "../lib/sales-returns.js";
import { getActorId } from "../middleware/auth.js";

const line = z.object({ id: z.string().max(100), siCode: z.string().max(100), refCode: z.string().max(100), description: z.string().max(500), qty: z.string().regex(/^[1-9]\d{0,8}$/), price: z.string().regex(/^\d{0,10}(\.\d{1,2})?$/).default(""), marginPercent: z.string().regex(/^-?\d{0,6}(\.\d{1,2})?$/).default(""), image: z.object({ name: z.string().max(255), data: z.string().max(700000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/) }).nullable() });
const schema = z.object({ weaverId: z.uuid(), date: z.iso.date(), lines: z.array(line).min(1).max(20) });
function serialize(row: { uuid: string; weaverId: string; entryDate: Date; lines: unknown; rowCreatedTime: Date; weaver: { name: string } }) {
  const lines = row.lines as Array<{ siCode: string; image: unknown }>;
  const date = row.entryDate.toISOString().slice(0, 10).split("-").reverse().join("-");
  return { id: row.uuid, weaverId: row.weaverId, weaverName: row.weaver.name, date, siCodes: lines.map((item) => item.siCode).filter(Boolean).join(", ") || "—", lineCount: lines.length, imageCount: lines.filter((item) => item.image).length, createdAt: row.rowCreatedTime.getTime() };
}
export const sareeEntriesRouter = Router();
sareeEntriesRouter.get("/", async (_req, res) => {
  const [entries, sales, returnedIds] = await Promise.all([prisma.sareeEntry.findMany({ include: { weaver: { select: { name: true } } }, orderBy: { rowCreatedTime: "desc" }, take: 1000 }), prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY" }, select: { uuid: true, company: true, values: true } }), returnedSaleIds()]);
  const salesByCode = new Map<string, { company: string; values: Record<string, unknown> }>();
  for (const sale of sales) { const values = sale.values as Record<string, unknown>; if (typeof values.sareeCode === "string" && !isSaleReturned(sale, returnedIds)) salesByCode.set(values.sareeCode, { company: sale.company, values }); }
  const data = entries.map((entry) => { const base = serialize(entry); const sale = salesByCode.get(base.siCodes); return { ...base, status: sale ? "SOLD" : "AVAILABLE", price: typeof sale?.values.price === "string" ? sale.values.price : "", customerName: typeof sale?.values.customerName === "string" ? sale.values.customerName : "", billedCompany: sale ? (sale.company === "SP_ARUL_BAALAJI_SILKS" ? "S P Arul Baalaji Silks" : "Sri Laxmi Traders") : "", billNo: typeof sale?.values.invoiceNo === "string" ? sale.values.invoiceNo : "" }; }).sort((a, b) => Number(b.siCodes.split(",")[0]) - Number(a.siCodes.split(",")[0]));
  res.json({ data });
});
sareeEntriesRouter.get("/next-si-code", async (_req, res) => {
  const counter = await prisma.sequenceCounter.findUnique({
    where: { key: "SAREE_SI" },
    select: { nextValue: true },
  });
  const nextValue = counter ? Number(counter.nextValue) : 1;
  res.json({ data: { siCode: formatSareeSiCode(nextValue) } });
});
sareeEntriesRouter.get("/:id", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Saree entry not found.");
  const entry = await prisma.sareeEntry.findUnique({ where: { uuid: id }, include: { weaver: { select: { name: true } } } });
  if (!entry) throw notFound("Saree entry not found.");
  const lines: Array<Record<string, unknown>> = (entry.lines as Array<Record<string, unknown>>).map((line) => ({
    ...line,
    description: typeof line.description === "string"
      ? line.description
      : [line.brandName, line.itemName].filter((value): value is string => typeof value === "string" && value.length > 0).join(" "),
  }));
  const codes = lines.map((line) => typeof line.siCode === "string" ? line.siCode : "").filter(Boolean);
  const [activityRecords, returnedIds] = await Promise.all([prisma.businessRecord.findMany({ where: { kind: { in: ["SALES_ENTRY", "RETURN_CREDIT_DEBIT_NOTE"] } }, orderBy: { rowCreatedTime: "asc" } }), returnedSaleIds()]);
  const activityLog = activityRecords.flatMap((record) => {
    const values = record.values as Record<string, unknown>;
    if (typeof values.sareeCode !== "string" || !codes.includes(values.sareeCode)) return [];
    const isSale = record.kind === "SALES_ENTRY"; const company = record.company === "SP_ARUL_BAALAJI_SILKS" ? "S P Arul Baalaji Silks" : "Sri Laxmi Traders";
    return [{ sareeCode: values.sareeCode, event: isSale ? "SOLD" : "RETURNED", date: record.recordDate.toISOString().slice(0, 10), time: record.rowCreatedTime.toISOString(), company, invoiceNo: typeof values.invoiceNo === "string" ? values.invoiceNo : "—", customerName: typeof values.customerName === "string" ? values.customerName : "—", price: typeof values.price === "string" ? values.price : "", reason: typeof values.returnReason === "string" ? values.returnReason : "", returned: isSale ? isSaleReturned(record, returnedIds) : true }];
  });
  const inventory = lines.map((line) => {
    const sareeCode = typeof line.siCode === "string" ? line.siCode : ""; const activeSale = [...activityRecords].reverse().find((record) => { const values = record.values as Record<string, unknown>; return record.kind === "SALES_ENTRY" && values.sareeCode === sareeCode && !isSaleReturned(record, returnedIds); }); const values = activeSale?.values as Record<string, unknown> | undefined;
    return { sareeCode, date: entry.entryDate.toISOString().slice(0, 10), weaverName: entry.weaver.name, description: typeof line.description === "string" ? line.description : "", qty: typeof line.qty === "string" ? line.qty : "1", status: activeSale ? "SOLD" : "AVAILABLE", price: typeof values?.price === "string" ? values.price : "", customerName: typeof values?.customerName === "string" ? values.customerName : "", billedCompany: activeSale ? (activeSale.company === "SP_ARUL_BAALAJI_SILKS" ? "S P Arul Baalaji Silks" : "Sri Laxmi Traders") : "", billNo: typeof values?.invoiceNo === "string" ? values.invoiceNo : "" };
  });
  res.json({ data: { ...serialize(entry), lines, inventory, activityLog } });
});
sareeEntriesRouter.post("/", async (req, res) => {
  const input = schema.parse(req.body);
  const weaver = await prisma.weaver.findFirst({ where: { uuid: input.weaverId, status: "ACTIVE" } });
  if (!weaver) throw notFound("Active weaver not found.");
  const actor = getActorId(req);
  const basePrice = Number((weaver.details as Record<string, unknown>).basePrice ?? 0) || 0;
  const entries = await prisma.$transaction(async (tx) => {
    const firstSiCode = await allocateSequenceRange(tx, "SAREE_SI", input.lines.length, actor);
    const lines = input.lines.map((line, index) => {
      const enteredPrice = line.price.trim() ? Number(line.price) : 0;
      const enteredMargin = line.marginPercent.trim() ? Number(line.marginPercent) : 0;
      const price = line.price.trim() ? enteredPrice : line.marginPercent.trim() && basePrice > 0 ? basePrice * (1 + enteredMargin / 100) : 0;
      const marginPercent = basePrice > 0 && (line.price.trim() || line.marginPercent.trim()) ? ((price - basePrice) / basePrice) * 100 : 0;
      return {
        ...line,
        price: price > 0 ? price.toFixed(2) : "",
        marginPercent: basePrice > 0 && (line.price.trim() || line.marginPercent.trim()) ? marginPercent.toFixed(2) : "",
      siCode: formatSareeSiCode(firstSiCode + index),
      refCode: "1",
      };
    });

    return Promise.all(lines.map((line) => tx.sareeEntry.create({
      data: {
        weaverId: input.weaverId,
        entryDate: new Date(`${input.date}T00:00:00Z`),
        lines: [line],
        rowCreatedUserId: actor,
        rowUpdatedUserId: actor,
      },
      include: { weaver: { select: { name: true } } },
    })));
  });
  res.status(201).json({ data: entries.map(serialize) });
});
sareeEntriesRouter.delete("/:id", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Saree entry not found.");
  const entry = await prisma.sareeEntry.findUnique({ where: { uuid: id }, select: { lines: true } });
  if (!entry) throw notFound("Saree entry not found.");
  const codes = (entry.lines as Array<Record<string, unknown>>).map((line) => line.siCode).filter((code): code is string => typeof code === "string");
  const sales = await prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY" }, select: { values: true } });
  if (sales.some((sale) => { const values = sale.values as Record<string, unknown>; return typeof values.sareeCode === "string" && codes.includes(values.sareeCode); })) throw validationError([{ field: "sareeCode", message: "A billed saree cannot be removed. Remove its sales entry first." }]);
  const result = await prisma.sareeEntry.deleteMany({ where: { uuid: id } });
  if (!result.count) throw notFound("Saree entry not found.");
  res.status(204).end();
});
