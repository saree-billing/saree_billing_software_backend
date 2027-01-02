import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { isSaleReturned, returnedSaleIds } from "../lib/sales-returns.js";

const querySchema = z.object({
  search: z.string().trim().max(120).optional().default(""),
  status: z.enum(["all", "available", "sold"]).optional().default("all"),
  company: z.enum(["all", "sp-arul-baalaji-silks", "sri-laxmi-traders"]).optional().default("all"),
  customer: z.string().trim().max(200).optional().default(""),
  from: z.iso.date().optional(), to: z.iso.date().optional(),
});
type Sale = { uuid: string; company: "SP_ARUL_BAALAJI_SILKS" | "SRI_LAXMI_TRADERS"; recordDate: Date; values: unknown };
const valuesOf = (value: unknown): Record<string, string> => typeof value === "object" && value !== null ? value as Record<string, string> : {};
const companyLabel = (company: Sale["company"]) => company === "SP_ARUL_BAALAJI_SILKS" ? "S P Arul Baalaji Silks" : "Sri Laxmi Traders";

/** Read-only shared inventory, derived from individual Saree Entry records. */
export const sareeInventoryRouter = Router();
sareeInventoryRouter.get("/", async (req, res) => {
  const query = querySchema.parse(req.query);
  const [entries, sales, returnedIds] = await Promise.all([
    prisma.sareeEntry.findMany({ include: { weaver: { select: { name: true, details: true } } }, orderBy: { entryDate: "desc" } }),
    prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY" }, orderBy: { recordDate: "desc" } }),
    returnedSaleIds(),
  ]);
  const salesByCode = new Map<string, Sale>();
  for (const sale of sales) { const values = valuesOf(sale.values); if (values.sareeCode && !isSaleReturned(sale, returnedIds)) salesByCode.set(values.sareeCode, sale); }
  const rows = entries.flatMap((entry) => (entry.lines as Array<Record<string, unknown>>).map((line) => {
    const sareeCode = typeof line.siCode === "string" ? line.siCode : "";
    const sale = salesByCode.get(sareeCode); const values = sale ? valuesOf(sale.values) : {};
    const basePrice = Number((entry.weaver.details as Record<string, unknown>).basePrice ?? 0) || 0;
    return { id: entry.uuid, sareeCode, refCode: typeof line.refCode === "string" ? line.refCode : "1", date: entry.entryDate.toISOString().slice(0, 10), weaverName: entry.weaver.name, basePrice: basePrice > 0 ? basePrice.toFixed(2) : "", description: typeof line.description === "string" ? line.description : "", qty: typeof line.qty === "string" ? line.qty : "1", status: sale ? "SOLD" : "AVAILABLE", sale: sale ? { date: sale.recordDate.toISOString().slice(0, 10), company: companyLabel(sale.company), customerName: values.customerName ?? "", invoiceNo: values.invoiceNo ?? "", price: values.price ?? "" } : null };
  })).filter((row) => {
    const haystack = [row.sareeCode, row.weaverName, row.description, row.sale?.customerName, row.sale?.invoiceNo, row.sale?.company].join(" ").toLowerCase();
    const expectedCompany = query.company === "sp-arul-baalaji-silks" ? "S P Arul Baalaji Silks" : query.company === "sri-laxmi-traders" ? "Sri Laxmi Traders" : undefined;
    return (!query.search || haystack.includes(query.search.toLowerCase())) && (query.status === "all" || row.status.toLowerCase() === query.status) && (!expectedCompany || row.sale?.company === expectedCompany) && (!query.customer || row.sale?.customerName.toLowerCase().includes(query.customer.toLowerCase())) && (!query.from || row.date >= query.from) && (!query.to || row.date <= query.to);
  });
  res.json({ data: rows });
});
