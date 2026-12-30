import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getActorId } from "../middleware/auth.js";
import { notFound, validationError } from "../lib/errors.js";
import { allocateSequence } from "../lib/sequences.js";
import { isSaleReturned, returnedSaleIds } from "../lib/sales-returns.js";

const companySchema = z.enum(["sp-arul-baalaji-silks", "sri-laxmi-traders"]);
const kindSchema = z.enum(["raw-material-purchase", "raw-material-purchase-return", "third-party-purchase", "third-party-purchase-return", "weaver-sarees", "sales-entry", "return-credit-debit-note", "payment-entry", "stock-barcode"]);
const inputSchema = z.object({
  date: z.iso.date(),
  values: z.record(z.string().max(80), z.string().max(4000)),
});
const posSaleSchema = z.object({
  date: z.iso.date(), customerName: z.string().trim().min(1).max(200), creditDays: z.string().regex(/^\d{1,4}$/),
  lines: z.array(z.object({ sareeCode: z.string().regex(/^\d{4}$/), price: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), qty: z.string().regex(/^[1-9]\d{0,8}$/), discountPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/), taxPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/) })).min(1).max(100),
});
const returnSchema = z.object({ saleRecordIds: z.array(z.uuid()).min(1).max(100), reason: z.string().trim().max(1000).optional().default("") });
const purchaseReturnSchema = z.object({ purchaseRecordIds: z.array(z.uuid()).min(1).max(100), reason: z.string().trim().max(1000).optional().default("") });
const purchaseReturnKindSchema = z.enum(["raw-material-purchase-return", "third-party-purchase-return"]);
const paymentSchema = z.object({ invoiceNo: z.string().trim().min(1).max(80), date: z.iso.date(), amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), mode: z.string().trim().min(1).max(80), referenceNo: z.string().trim().max(100).default(""), notes: z.string().trim().max(1000).default("") });
const customerPaymentSchema = z.object({ customerName: z.string().trim().min(1).max(200), date: z.iso.date(), amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), mode: z.string().trim().min(1).max(80), referenceNo: z.string().trim().max(100).default(""), notes: z.string().trim().max(1000).default("") });
const SAREE_HSN_CODE = "50072010";

const companyMap = {
  "sp-arul-baalaji-silks": "SP_ARUL_BAALAJI_SILKS",
  "sri-laxmi-traders": "SRI_LAXMI_TRADERS",
} as const;
const kindMap = {
  "raw-material-purchase": "RAW_MATERIAL_PURCHASE",
  "raw-material-purchase-return": "RAW_MATERIAL_PURCHASE_RETURN",
  "third-party-purchase": "THIRD_PARTY_PURCHASE",
  "third-party-purchase-return": "THIRD_PARTY_PURCHASE_RETURN",
  "weaver-sarees": "WEAVER_SAREES",
  "sales-entry": "SALES_ENTRY",
  "return-credit-debit-note": "RETURN_CREDIT_DEBIT_NOTE",
  "payment-entry": "PAYMENT_ENTRY",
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
function salesInvoiceKey(company: keyof typeof companyMap) { return company === "sp-arul-baalaji-silks" ? "SALES_INVOICE_SP_ARUL_BAALAJI" as const : "SALES_INVOICE_SRI_LAXMI" as const; }
function stateCodeFromGstin(gstin: string | undefined) { const code = (gstin ?? "").trim().slice(0, 2); return /^\d{2}$/.test(code) ? code : ""; }
function amount(value: string | undefined) { return Number(value) || 0; }
function money(value: number) { return value.toFixed(2); }
async function validateSale(values: Record<string, string>, exceptId?: string) {
  const sareeCode = values.sareeCode?.trim() ?? "";
  if (!/^\d{4}$/.test(sareeCode)) throw validationError([{ field: "sareeCode", message: "Select a valid four-digit Saree Code." }]);
  const [entries, sales, returnedIds] = await Promise.all([
    prisma.sareeEntry.findMany({ select: { lines: true } }),
    prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY", ...(exceptId ? { NOT: { uuid: exceptId } } : {}) }, select: { uuid: true, values: true } }),
    returnedSaleIds(),
  ]);
  if (!entries.some((entry) => (entry.lines as Array<Record<string, unknown>>).some((line) => line.siCode === sareeCode))) throw validationError([{ field: "sareeCode", message: "This Saree Code is not available in Saree Entry." }]);
  if (sales.some((sale) => recordValues(sale.values).sareeCode === sareeCode && !isSaleReturned(sale, returnedIds))) throw validationError([{ field: "sareeCode", message: "This saree has already been billed." }]);
}

export const businessRecordsRouter = Router();

businessRecordsRouter.get("/:company/:returnKind/purchase-lookup", async (req, res) => {
  const company = companyMap[companySchema.parse(req.params.company ?? "")]; const returnKind = purchaseReturnKindSchema.parse(req.params.returnKind ?? ""); const invoiceNo = typeof req.query.invoiceNo === "string" ? req.query.invoiceNo.trim() : "";
  if (!invoiceNo) throw validationError([{ field: "invoiceNo", message: "Enter the original Invoice Number." }]);
  const purchaseKind = returnKind === "raw-material-purchase-return" ? "RAW_MATERIAL_PURCHASE" : "THIRD_PARTY_PURCHASE";
  const purchases = await prisma.businessRecord.findMany({ where: { company, kind: purchaseKind }, orderBy: { recordDate: "desc" } });
  res.json({ data: purchases.filter((record) => { const values = recordValues(record.values); return values.returned !== "true" && (values.billNo ?? "").toLowerCase() === invoiceNo.toLowerCase(); }).map(serialize) });
});

businessRecordsRouter.post("/:company/:returnKind/purchase-return", async (req, res) => {
  const company = companyMap[companySchema.parse(req.params.company ?? "")]; const returnKindKey = purchaseReturnKindSchema.parse(req.params.returnKind ?? ""); const input = purchaseReturnSchema.parse(req.body); const actor = getActorId(req);
  const purchaseKind = returnKindKey === "raw-material-purchase-return" ? "RAW_MATERIAL_PURCHASE" : "THIRD_PARTY_PURCHASE"; const returnKind = returnKindKey === "raw-material-purchase-return" ? "RAW_MATERIAL_PURCHASE_RETURN" : "THIRD_PARTY_PURCHASE_RETURN";
  const purchases = await prisma.businessRecord.findMany({ where: { uuid: { in: input.purchaseRecordIds }, company, kind: purchaseKind } });
  if (purchases.length !== input.purchaseRecordIds.length || purchases.some((record) => recordValues(record.values).returned === "true")) throw validationError([{ field: "purchaseRecordIds", message: "One or more purchase items are unavailable for return." }]);
  const returns = await prisma.$transaction((tx) => Promise.all(purchases.map(async (record) => { const original = recordValues(record.values); await tx.businessRecord.update({ where: { uuid: record.uuid }, data: { values: { ...original, returned: "true", returnedAt: new Date().toISOString() }, rowUpdatedUserId: actor } }); return tx.businessRecord.create({ data: { company, kind: returnKind, recordDate: new Date(), values: { ...original, originalPurchaseId: record.uuid, originalBillNo: original.billNo ?? "", returnReason: input.reason, returnStatus: "RETURNED" }, rowCreatedUserId: actor, rowUpdatedUserId: actor } }); })));
  res.status(201).json({ data: returns.map(serialize) });
});

businessRecordsRouter.get("/:company/return-credit-debit-note/lookup", async (req, res) => {
  companySchema.parse(req.params.company ?? ""); const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
  if (!query) throw validationError([{ field: "query", message: "Enter the original Invoice Number." }]);
  const returnCompany = companyMap[companySchema.parse(req.params.company ?? "")];
  const [sales, returnedIds] = await Promise.all([
    prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY", company: returnCompany }, orderBy: { recordDate: "desc" } }),
    returnedSaleIds(),
  ]);
  const active = sales.filter((sale) => !isSaleReturned(sale, returnedIds));
  const matches = active.filter((sale) => (recordValues(sale.values).invoiceNo ?? "").toLowerCase() === query.toLowerCase());
  res.json({ data: matches.map((sale) => ({ id: sale.uuid, date: sale.recordDate.toISOString().slice(0, 10), company: sale.company === "SP_ARUL_BAALAJI_SILKS" ? "S P Arul Baalaji Silks" : "Sri Laxmi Traders", values: recordValues(sale.values) })) });
});

businessRecordsRouter.post("/:company/return-credit-debit-note/return", async (req, res) => {
  const returnCompanyKey = companySchema.parse(req.params.company ?? ""); const returnCompany = companyMap[returnCompanyKey]; const input = returnSchema.parse(req.body); const actor = getActorId(req);
  const [originalSales, returnedIds] = await Promise.all([
    prisma.businessRecord.findMany({ where: { uuid: { in: input.saleRecordIds }, kind: "SALES_ENTRY" } }),
    returnedSaleIds(),
  ]);
  if (originalSales.length !== input.saleRecordIds.length || originalSales.some((sale) => sale.company !== returnCompany || isSaleReturned(sale, returnedIds))) throw validationError([{ field: "saleRecordIds", message: "Returns are allowed only in the original selling company. One or more selected sarees are unavailable." }]);
  const returns = await prisma.$transaction((tx) => Promise.all(originalSales.map(async (sale) => {
    const original = recordValues(sale.values);
    // Keep the original SALES_ENTRY row untouched: the bill, invoice preview
    // and sales report must remain exactly as they were generated. The return
    // is a separate document linked by originalSaleId.
    return tx.businessRecord.create({ data: { company: returnCompany, kind: "RETURN_CREDIT_DEBIT_NOTE", recordDate: new Date(), values: { ...original, originalSaleId: sale.uuid, originalCompany: sale.company, returnReason: input.reason, returnStatus: "RETURNED" }, rowCreatedUserId: actor, rowUpdatedUserId: actor } });
  })));
  res.status(201).json({ data: returns.map(serialize) });
});

businessRecordsRouter.post("/:company/payment-entry", async (req, res) => {
  const company = companyMap[companySchema.parse(req.params.company ?? "")]; const input = paymentSchema.parse(req.body); const actor = getActorId(req);
  const sales = await prisma.businessRecord.findMany({ where: { company, kind: "SALES_ENTRY" } }); const invoiceSales = sales.filter((record) => recordValues(record.values).invoiceNo === input.invoiceNo);
  if (!invoiceSales.length) throw validationError([{ field: "invoiceNo", message: "Invoice Number was not found for this company." }]);
  const customerName = recordValues(invoiceSales[0]!.values).customerName ?? ""; const invoiceTotal = invoiceSales.reduce((sum, record) => { const v = recordValues(record.values); const base = amount(v.price) * amount(v.qty) * (1 - amount(v.discountPercent) / 100); const hasSplit = v.cgstAmount !== undefined || v.sgstAmount !== undefined || v.igstAmount !== undefined; return sum + base + (hasSplit ? amount(v.cgstAmount) + amount(v.sgstAmount) + amount(v.igstAmount) : base * amount(v.taxPercent) / 100); }, 0);
  const payments = await prisma.businessRecord.findMany({ where: { company, kind: "PAYMENT_ENTRY" } }); const paid = payments.filter((record) => recordValues(record.values).invoiceNo === input.invoiceNo).reduce((sum, record) => sum + amount(recordValues(record.values).amount), 0); const paymentAmount = amount(input.amount);
  if (paymentAmount <= 0 || paymentAmount > invoiceTotal - paid + .001) throw validationError([{ field: "amount", message: `Payment cannot exceed the invoice outstanding amount of ${money(Math.max(0, invoiceTotal - paid))}.` }]);
  const record = await prisma.businessRecord.create({ data: { company, kind: "PAYMENT_ENTRY", recordDate: new Date(`${input.date}T00:00:00Z`), values: { invoiceNo: input.invoiceNo, customerName, amount: money(paymentAmount), mode: input.mode, referenceNo: input.referenceNo, notes: input.notes }, rowCreatedUserId: actor, rowUpdatedUserId: actor } }); res.status(201).json({ data: serialize(record) });
});

businessRecordsRouter.post("/:company/customer-payment-entry", async (req, res) => {
  const companyKey = companySchema.parse(req.params.company ?? ""); const company = companyMap[companyKey]; const input = customerPaymentSchema.parse(req.body); const actor = getActorId(req); const paymentAmount = amount(input.amount);
  if (paymentAmount <= 0) throw validationError([{ field: "amount", message: "Enter a payment amount greater than zero." }]);
  const [sales, payments] = await Promise.all([
    prisma.businessRecord.findMany({ where: { company, kind: "SALES_ENTRY" }, orderBy: [{ recordDate: "asc" }, { rowCreatedTime: "asc" }] }),
    prisma.businessRecord.findMany({ where: { company, kind: "PAYMENT_ENTRY" } }),
  ]);
  const customerSales = sales.filter((record) => recordValues(record.values).customerName?.trim().toLowerCase() === input.customerName.trim().toLowerCase());
  const invoiceGroups = new Map<string, typeof customerSales>();
  for (const sale of customerSales) { const invoiceNo = recordValues(sale.values).invoiceNo?.trim() ?? ""; if (!invoiceNo) continue; const group = invoiceGroups.get(invoiceNo) ?? []; group.push(sale); invoiceGroups.set(invoiceNo, group); }
  const allocations: Array<{ invoiceNo: string; amount: number; outstanding: number }> = [];
  let remaining = paymentAmount;
  for (const [invoiceNo, invoiceSales] of invoiceGroups) {
    const invoiceTotal = invoiceSales.reduce((sum, record) => { const v = recordValues(record.values); const base = amount(v.price) * amount(v.qty) * (1 - amount(v.discountPercent) / 100); const hasSplit = v.cgstAmount !== undefined || v.sgstAmount !== undefined || v.igstAmount !== undefined; return sum + base + (hasSplit ? amount(v.cgstAmount) + amount(v.sgstAmount) + amount(v.igstAmount) : base * amount(v.taxPercent) / 100); }, 0);
    const paid = payments.filter((record) => recordValues(record.values).invoiceNo === invoiceNo).reduce((sum, record) => sum + amount(recordValues(record.values).amount), 0);
    const outstanding = Math.max(0, invoiceTotal - paid);
    if (outstanding <= 0.001 || remaining <= 0.001) continue;
    const allocated = Math.min(remaining, outstanding); remaining -= allocated;
    allocations.push({ invoiceNo, amount: allocated, outstanding });
  }
  if (!customerSales.length) throw validationError([{ field: "customerName", message: "No sales invoices were found for this customer." }]);
  if (!allocations.length) throw validationError([{ field: "amount", message: "This customer has no outstanding invoice balance." }]);
  const records = await prisma.$transaction((tx) => Promise.all(allocations.map((allocation) => tx.businessRecord.create({ data: { company, kind: "PAYMENT_ENTRY", recordDate: new Date(`${input.date}T00:00:00Z`), values: { invoiceNo: allocation.invoiceNo, customerName: input.customerName.trim(), amount: money(allocation.amount), mode: input.mode, referenceNo: input.referenceNo, notes: input.notes, allocationType: "CUSTOMER_OLDEST_FIRST" }, rowCreatedUserId: actor, rowUpdatedUserId: actor } }))));
  res.status(201).json({ data: { records: records.map(serialize), allocations, unappliedAmount: money(Math.max(0, remaining)) } });
});

businessRecordsRouter.get("/:company/sales-entry/next-invoice-number", async (req, res) => {
  const company = companySchema.parse(req.params.company ?? "");
  const counter = await prisma.sequenceCounter.findUnique({ where: { key: salesInvoiceKey(company) }, select: { nextValue: true } });
  res.json({ data: { invoiceNo: String(counter ? Number(counter.nextValue) : 1).padStart(2, "0") } });
});

businessRecordsRouter.get("/:company/sales-entry/check/:sareeCode", async (req, res) => {
  companySchema.parse(req.params.company ?? "");
  const sareeCode = req.params.sareeCode ?? "";
  if (!/^\d{4}$/.test(sareeCode)) throw validationError([{ field: "sareeCode", message: "Enter a valid four-digit Saree Code." }]);
  const entries = await prisma.sareeEntry.findMany({ include: { weaver: { select: { name: true } } } });
  const entry = entries.find((row) => (row.lines as Array<Record<string, unknown>>).some((line) => line.siCode === sareeCode));
  if (!entry) return res.json({ data: { sareeCode, available: false, reason: "This Saree Code was not found in Saree Entry." } });
  const [sales, returnedIds] = await Promise.all([
    prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY" }, select: { uuid: true, company: true, values: true } }),
    returnedSaleIds(),
  ]);
  const sale = sales.find((row) => recordValues(row.values).sareeCode === sareeCode && !isSaleReturned(row, returnedIds));
  if (sale) return res.json({ data: { sareeCode, available: false, reason: `This saree is already billed under ${sale.company === "SP_ARUL_BAALAJI_SILKS" ? "S P Arul Baalaji Silks" : "Sri Laxmi Traders"}.` } });
  const line = (entry.lines as Array<Record<string, unknown>>).find((row) => row.siCode === sareeCode) ?? {};
  res.json({ data: { sareeCode, available: true, description: typeof line.description === "string" ? line.description : "", qty: typeof line.qty === "string" ? line.qty : "1", weaverName: entry.weaver.name } });
});

businessRecordsRouter.post("/:company/sales-entry/pos", async (req, res) => {
  const companyKey = companySchema.parse(req.params.company ?? ""); const company = companyMap[companyKey]; const input = posSaleSchema.parse(req.body); const actor = getActorId(req);
  const codes = input.lines.map((line) => line.sareeCode);
  if (new Set(codes).size !== codes.length) throw validationError([{ field: "lines", message: "The same Saree Code cannot be added twice." }]);
  const [entries, priorSales, customer, profile, returnedIds] = await Promise.all([prisma.sareeEntry.findMany({ select: { lines: true } }), prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY" }, select: { uuid: true, values: true } }), prisma.masterRecord.findFirst({ where: { kind: "CUSTOMER", values: { path: ["name"], equals: input.customerName } } }), prisma.companyInvoiceProfile.findUnique({ where: { company } }), returnedSaleIds()]);
  const existingCodes = new Set(entries.flatMap((entry) => (entry.lines as Array<Record<string, unknown>>).map((line) => line.siCode)).filter((code): code is string => typeof code === "string")); const soldCodes = new Set(priorSales.filter((sale) => !isSaleReturned(sale, returnedIds)).map((sale) => recordValues(sale.values).sareeCode));
  const invalid = codes.find((code) => !existingCodes.has(code) || soldCodes.has(code));
  if (invalid) throw validationError([{ field: "sareeCode", message: `Saree Code ${invalid} is unavailable. Check it again and remove it from the bill.` }]);
  const customerValues = recordValues(customer?.values); const profileValues = recordValues(profile?.values); const customerStateCode = customerValues.stateCode?.trim() || stateCodeFromGstin(customerValues.gstin); const sellerStateCode = profileValues.stateCode?.trim() || stateCodeFromGstin(profileValues.gstin);
  if (!customerStateCode) throw validationError([{ field: "customerName", message: "The selected customer needs a valid State Code before billing." }]);
  if (!sellerStateCode) throw validationError([{ field: "company", message: "Configure a valid company GSTIN or State Code in Invoice Settings before billing." }]);
  const taxType = customerStateCode === sellerStateCode ? "INTRA" : "INTER";
  const records = await prisma.$transaction(async (tx) => {
    const invoiceNo = String(await allocateSequence(tx, salesInvoiceKey(companyKey), actor)).padStart(2, "0");
    return Promise.all(input.lines.map((line) => { const taxable = amount(line.price) * amount(line.qty) * (1 - amount(line.discountPercent) / 100); const cgstAmount = taxType === "INTRA" ? taxable * .025 : 0; const sgstAmount = taxType === "INTRA" ? taxable * .025 : 0; const igstAmount = taxType === "INTER" ? taxable * .05 : 0; return tx.businessRecord.create({ data: { company, kind: "SALES_ENTRY", recordDate: new Date(`${input.date}T00:00:00Z`), values: { customerName: input.customerName, invoiceNo, creditDays: input.creditDays, sareeCode: line.sareeCode, hsnCode: SAREE_HSN_CODE, price: line.price, qty: line.qty, discountPercent: line.discountPercent, taxPercent: "5", taxType, customerStateCode, sellerStateCode, cgstRate: taxType === "INTRA" ? "2.5" : "0", sgstRate: taxType === "INTRA" ? "2.5" : "0", igstRate: taxType === "INTER" ? "5" : "0", cgstAmount: money(cgstAmount), sgstAmount: money(sgstAmount), igstAmount: money(igstAmount) }, rowCreatedUserId: actor, rowUpdatedUserId: actor } }); }));
  });
  res.status(201).json({ data: records.map(serialize) });
});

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
  if (kind === "PAYMENT_ENTRY") throw validationError([{ field: "kind", message: "Payments must be recorded through Payment Entry against an invoice." }]);
  const input = inputSchema.parse(req.body);
  if (kind === "SALES_ENTRY") await validateSale(input.values);
  const actor = getActorId(req);
  const record = await prisma.businessRecord.create({ data: { company, kind, recordDate: new Date(`${input.date}T00:00:00Z`), values: input.values, rowCreatedUserId: actor, rowUpdatedUserId: actor } });
  res.status(201).json({ data: serialize(record) });
});

businessRecordsRouter.patch("/:company/:kind/:id", async (req, res) => {
  const { company, kind } = scope(req.params);
  if (kind === "SALES_ENTRY") throw validationError([{ field: "kind", message: "Saved sales entries cannot be edited. Use Sales Entry Return for a return." }]);
  const input = inputSchema.parse(req.body);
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
  if (kind === "SALES_ENTRY") throw validationError([{ field: "kind", message: "Saved sales entries cannot be deleted. Use Sales Entry Return for a return." }]);
  const deleted = await prisma.businessRecord.deleteMany({ where: { uuid: req.params.id ?? "", company, kind } });
  if (!deleted.count) throw notFound("Business record not found.");
  res.status(204).end();
});
