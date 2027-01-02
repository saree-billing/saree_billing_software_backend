import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { getActorId } from "../middleware/auth.js";
import { notFound, validationError } from "../lib/errors.js";
import { allocateSequence, allocateSequenceRange } from "../lib/sequences.js";
import { isSaleReturned, returnedSaleIds } from "../lib/sales-returns.js";

const companySchema = z.enum(["sp-arul-baalaji-silks", "sri-laxmi-traders"]);
const kindSchema = z.enum(["raw-material-purchase", "raw-material-purchase-return", "third-party-purchase", "third-party-purchase-return", "weaver-sarees", "sales-entry", "return-credit-debit-note", "payment-entry", "third-party-payment", "stock-barcode"]);
const inputSchema = z.object({
  date: z.iso.date(),
  values: z.record(z.string().max(80), z.string().max(2_000_000)),
});
const posSaleSchema = z.object({
  date: z.iso.date(), customerName: z.string().trim().min(1).max(200), creditDays: z.string().regex(/^\d{1,4}$/),
  lines: z.array(z.object({ sareeCode: z.string().regex(/^\d{4}$/), price: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), qty: z.string().regex(/^[1-9]\d{0,8}$/), discountPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/), taxPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/), marginPercent: z.string().regex(/^-?\d{1,6}(\.\d{1,2})?$/).optional() })).min(1).max(100),
});
const returnSchema = z.object({ saleRecordIds: z.array(z.uuid()).min(1).max(100), reason: z.string().trim().max(1000).optional().default("") });
const purchaseReturnSchema = z.object({ purchaseRecordIds: z.array(z.uuid()).min(1).max(100), reason: z.string().trim().max(1000).optional().default("") });
const thirdPartyReturnLinesSchema = z.object({ purchaseId: z.uuid(), lineIndexes: z.array(z.number().int().min(0)).min(1).max(40), reason: z.string().trim().max(1000).default("") });
const purchaseReturnKindSchema = z.enum(["raw-material-purchase-return", "third-party-purchase-return"]);
const paymentSchema = z.object({ invoiceNo: z.string().trim().min(1).max(80), date: z.iso.date(), amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), mode: z.string().trim().min(1).max(80), notes: z.string().trim().max(1000).default("") });
const customerPaymentSchema = z.object({ customerName: z.string().trim().min(1).max(200), date: z.iso.date(), amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), mode: z.string().trim().min(1).max(80), notes: z.string().trim().max(1000).default("") });
const thirdPartyPaymentSchema = z.object({ purchaseId: z.uuid(), date: z.iso.date(), amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), mode: z.string().trim().min(1).max(80), notes: z.string().trim().max(1000).default("") });
const thirdPartyLedgerQuerySchema = z.object({ partyId: z.uuid(), mode: z.enum(["GST", "NON_GST"]), from: z.iso.date(), to: z.iso.date() });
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
  "third-party-payment": "THIRD_PARTY_PAYMENT",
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
function returnedLineIndexes(values: Record<string, string>) { try { const result = JSON.parse(values.returnedLineIndexes ?? "[]"); return Array.isArray(result) ? result.filter((index): index is number => Number.isInteger(index) && index >= 0) : []; } catch { return []; } }
function purchaseNetTotal(values: Record<string, string>) {
  const lines = (() => { try { const parsed = JSON.parse(values.lines ?? "[]"); return Array.isArray(parsed) ? parsed as Array<Record<string, unknown>> : []; } catch { return []; } })();
  const returned = new Set(returnedLineIndexes(values));
  return lines.length ? lines.reduce((sum, line, index) => sum + (returned.has(index) ? 0 : amount(String(line.netTotal ?? "0"))), 0) : amount(values.total);
}
function salesInvoiceKey(company: keyof typeof companyMap) { return company === "sp-arul-baalaji-silks" ? "SALES_INVOICE_SP_ARUL_BAALAJI" as const : "SALES_INVOICE_SRI_LAXMI" as const; }
function stateCodeFromGstin(gstin: string | undefined) { const code = (gstin ?? "").trim().slice(0, 2); return /^\d{2}$/.test(code) ? code : ""; }
function amount(value: string | undefined) { return Number(value) || 0; }
function money(value: number) { return value.toFixed(2); }
const thirdPartyLineSchema = z.object({
  siCode: z.string().trim().max(80).default(""), refCode: z.string().max(80).default(""),
  brand: z.string().max(120).default(""), brandId: z.string().max(50).default(""), item: z.string().trim().min(1).max(200), itemId: z.string().max(50).default(""),
  hsn: z.string().max(40).default(""), gstRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/),
  price: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), discount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/),
  qty: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/), image: z.string().max(1_400_000).default(""),
  taxable: z.string().optional(), cgstAmount: z.string().optional(), sgstAmount: z.string().optional(),
  igstAmount: z.string().optional(), netTotal: z.string().optional(),
});
async function validateThirdPartyPurchase(company: "SP_ARUL_BAALAJI_SILKS" | "SRI_LAXMI_TRADERS", values: Record<string, string>, exceptId?: string, requireBillNo = false) {
  const mode = values.mode;
  if (mode !== "GST" && mode !== "NON_GST") throw validationError([{ field: "mode", message: "Choose GST or non-GST purchase." }]);
  if (!values.partyId || (requireBillNo && !values.billNo?.trim())) throw validationError([{ field: "partyId", message: "Third party and bill number are required." }]);
  if (mode === "GST" && !values.invoiceNo?.trim()) throw validationError([{ field: "invoiceNo", message: "Invoice number is required for GST purchases." }]);
  const billNo = values.billNo?.trim() ?? "";
  const invoiceNo = values.invoiceNo?.trim() ?? "";
  let rawLines: unknown;
  try { rawLines = JSON.parse(values.lines ?? ""); } catch { throw validationError([{ field: "lines", message: "Purchase item rows are invalid." }]); }
  const parsed = z.array(thirdPartyLineSchema).min(1).max(40).safeParse(rawLines);
  if (!parsed.success) throw validationError([{ field: "lines", message: "Add valid item rows with SI code, item, price and quantity." }]);
  const existing = await prisma.businessRecord.findMany({ where: { company, kind: "THIRD_PARTY_PURCHASE", ...(exceptId ? { NOT: { uuid: exceptId } } : {}) }, select: { values: true } });
  if (billNo && existing.some((row) => { const prior = recordValues(row.values); return prior.mode === mode && prior.billNo?.trim().toLowerCase() === billNo.toLowerCase(); })) {
    throw validationError([{ field: "billNo", message: "This bill number is already recorded for this purchase type." }]);
  }
  if (mode === "GST" && existing.some((row) => { const prior = recordValues(row.values); return prior.mode === mode && prior.invoiceNo?.trim().toLowerCase() === invoiceNo.toLowerCase(); })) {
    throw validationError([{ field: "invoiceNo", message: "This GST invoice number is already recorded." }]);
  }
  const party = await prisma.masterRecord.findFirst({ where: { uuid: values.partyId, kind: "THIRD_PARTY" } });
  if (!party) throw validationError([{ field: "partyId", message: "Selected third party was not found." }]);
  const partyValues = recordValues(party.values);
  const companyProfile = await prisma.companyInvoiceProfile.findUnique({ where: { company } });
  const companyValues = recordValues(companyProfile?.values);
  const companyStateCode = companyValues.stateCode || companyValues.gstin?.slice(0, 2) || "";
  const partyStateCode = partyValues.stateCode || partyValues.gstin?.slice(0, 2) || "";
  if (mode === "GST" && !companyStateCode) throw validationError([{ field: "company", message: "Set the company GSTIN or state code in Invoice Settings before recording a GST purchase." }]);
  if (mode === "GST" && !partyStateCode) throw validationError([{ field: "partyId", message: "The selected third party needs a GSTIN or state code for a GST purchase." }]);
  const lines = parsed.data.map((line) => {
    if (amount(line.price) <= 0 || amount(line.qty) <= 0 || amount(line.discount) > amount(line.price) * amount(line.qty)) {
      throw validationError([{ field: "lines", message: "Price and quantity must be positive, and discount cannot exceed the line amount." }]);
    }
    const taxable = Math.max(0, amount(line.price) * amount(line.qty) - amount(line.discount));
    const tax = mode === "GST" ? taxable * amount(line.gstRate) / 100 : 0;
    const intra = mode === "GST" && !!partyStateCode && !!companyStateCode && partyStateCode === companyStateCode;
    return { ...line, taxable: money(taxable), cgstAmount: money(intra ? tax / 2 : 0), sgstAmount: money(intra ? tax / 2 : 0), igstAmount: money(mode === "GST" && !intra ? tax : 0), netTotal: money(taxable + tax) };
  });
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (!z.uuid().safeParse(line.itemId).success) throw validationError([{ field: `lines.${index}.itemId`, message: "Choose an item from the Purchase Item Master." }]);
    const item = await prisma.masterRecord.findFirst({ where: { uuid: line.itemId, kind: "PURCHASE_ITEM" } });
    if (!item) throw validationError([{ field: `lines.${index}.itemId`, message: "Selected purchase item was not found." }]);
    const itemValues = recordValues(item.values);
    line.item = itemValues.name ?? line.item;
    line.hsn = itemValues.hsn ?? line.hsn;
    line.gstRate = itemValues.gstRate ?? line.gstRate;
    line.brandId = itemValues.brandId ?? line.brandId;
    if (line.brandId) {
      if (!z.uuid().safeParse(line.brandId).success) throw validationError([{ field: `lines.${index}.brandId`, message: "Select a valid brand." }]);
      const brand = await prisma.masterRecord.findFirst({ where: { uuid: line.brandId, kind: "BRAND" } });
      if (!brand) throw validationError([{ field: `lines.${index}.brandId`, message: "Selected brand was not found." }]);
      line.brand = recordValues(brand.values).name ?? line.brand;
    }
    if (amount(line.price) <= 0 || amount(line.qty) <= 0 || amount(line.discount) > amount(line.price) * amount(line.qty)) throw validationError([{ field: `lines.${index}`, message: "Price and quantity must be positive, and discount cannot exceed the line amount." }]);
    const taxable = Math.max(0, amount(line.price) * amount(line.qty) - amount(line.discount));
    const tax = mode === "GST" ? taxable * amount(line.gstRate) / 100 : 0;
    const partyStateCode = partyValues.stateCode || partyValues.gstin?.slice(0, 2) || "";
    const intra = mode === "GST" && !!partyStateCode && !!companyStateCode && partyStateCode === companyStateCode;
    line.taxable = money(taxable); line.cgstAmount = money(intra ? tax / 2 : 0); line.sgstAmount = money(intra ? tax / 2 : 0); line.igstAmount = money(mode === "GST" && !intra ? tax : 0); line.netTotal = money(taxable + tax);
  }
  const total = lines.reduce((sum, line) => sum + amount(line.netTotal), 0);
  return { ...values, partyName: partyValues.name ?? values.partyName ?? "", partyGstin: partyValues.gstin ?? "", partyStateCode: partyValues.stateCode ?? partyValues.gstin?.slice(0, 2) ?? "", total: money(total), lines: JSON.stringify(lines) };
}
function thirdPartyBillSequence(company: "SP_ARUL_BAALAJI_SILKS" | "SRI_LAXMI_TRADERS") {
  return company === "SP_ARUL_BAALAJI_SILKS" ? "THIRD_PARTY_BILL_SP_ARUL_BAALAJI" as const : "THIRD_PARTY_BILL_SRI_LAXMI" as const;
}
async function allocateThirdPartyPurchaseNumbers(company: "SP_ARUL_BAALAJI_SILKS" | "SRI_LAXMI_TRADERS", values: Record<string, string>, actor: string) {
  const lines = JSON.parse(values.lines ?? "[]") as Array<Record<string, unknown>>;
  const numbers = await prisma.$transaction(async (tx) => {
    const bill = await allocateSequence(tx, thirdPartyBillSequence(company), actor);
    const siStart = await allocateSequenceRange(tx, "THIRD_PARTY_SI", lines.length, actor);
    return { bill, siStart };
  });
  const billNo = `TPB-${String(numbers.bill).padStart(6, "0")}`;
  return { ...values, billNo, lines: JSON.stringify(lines.map((line, index) => ({ ...line, siCode: `TPSI-${String(numbers.siStart + index).padStart(6, "0")}`, refCode: line.refCode || `${billNo}-${String(index + 1).padStart(2, "0")}` }))) };
}
async function allocateMissingThirdPartyLineNumbers(values: Record<string, string>, actor: string) {
  const lines = JSON.parse(values.lines ?? "[]") as Array<Record<string, unknown>>;
  const missing = lines.flatMap((line, index) => line.siCode ? [] : [index]);
  if (!missing.length) return values;
  const siStart = await prisma.$transaction((tx) => allocateSequenceRange(tx, "THIRD_PARTY_SI", missing.length, actor));
  let next = siStart;
  const billNo = values.billNo || "TPB";
  return { ...values, lines: JSON.stringify(lines.map((line, index) => missing.includes(index) ? { ...line, siCode: `TPSI-${String(next++).padStart(6, "0")}`, refCode: line.refCode || `${billNo}-${String(index + 1).padStart(2, "0")}` } : line)) };
}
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
  res.json({ data: purchases.filter((record) => { const values = recordValues(record.values); const lines = (() => { try { return JSON.parse(values.lines ?? "[]") as unknown[]; } catch { return []; } })(); const allReturned = lines.length > 0 && returnedLineIndexes(values).length >= lines.length; const matchesInvoice = (values.billNo ?? "").toLowerCase() === invoiceNo.toLowerCase() || (returnKind === "third-party-purchase-return" && (values.invoiceNo ?? "").toLowerCase() === invoiceNo.toLowerCase()); return !allReturned && values.returned !== "true" && matchesInvoice; }).map(serialize) });
});

businessRecordsRouter.post("/:company/third-party-purchase-return/lines", async (req, res) => {
  const company = companyMap[companySchema.parse(req.params.company ?? "")];
  const input = thirdPartyReturnLinesSchema.parse(req.body);
  if (new Set(input.lineIndexes).size !== input.lineIndexes.length) throw validationError([{ field: "lineIndexes", message: "Select each purchase item only once." }]);
  const actor = getActorId(req);
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.purchaseId}))`;
    const purchase = await tx.businessRecord.findFirst({ where: { uuid: input.purchaseId, company, kind: "THIRD_PARTY_PURCHASE" } });
    if (!purchase) throw validationError([{ field: "purchaseId", message: "Third-party purchase was not found." }]);
    const values = recordValues(purchase.values);
    const purchaseLines = (() => { try { const parsed = JSON.parse(values.lines ?? "[]"); return Array.isArray(parsed) ? parsed as Array<Record<string, unknown>> : []; } catch { return []; } })();
    const alreadyReturned = new Set(returnedLineIndexes(values));
    if (input.lineIndexes.some((index) => index >= purchaseLines.length || alreadyReturned.has(index))) throw validationError([{ field: "lineIndexes", message: "One or more selected item lines are not available for return." }]);
    const newlyReturned = [...alreadyReturned, ...input.lineIndexes];
    const isComplete = purchaseLines.length > 0 && newlyReturned.length >= purchaseLines.length;
    await tx.businessRecord.update({ where: { uuid: purchase.uuid }, data: { values: { ...values, returnedLineIndexes: JSON.stringify(newlyReturned), returned: isComplete ? "true" : "false" }, rowUpdatedUserId: actor } });
    const returnedLines = input.lineIndexes.map((index) => ({ ...purchaseLines[index]!, originalLineIndex: String(index) }));
    const returnTotal = input.lineIndexes.reduce((sum, index) => sum + amount(String(purchaseLines[index]?.netTotal ?? "0")), 0);
    return tx.businessRecord.create({ data: { company, kind: "THIRD_PARTY_PURCHASE_RETURN", recordDate: new Date(), values: { ...values, originalPurchaseId: purchase.uuid, returnedLines: JSON.stringify(returnedLines), returnTotal: money(returnTotal), returnReason: input.reason, returnedItemCount: String(input.lineIndexes.length) }, rowCreatedUserId: actor, rowUpdatedUserId: actor } });
  });
  res.status(201).json({ data: serialize(result) });
});

businessRecordsRouter.post("/:company/:returnKind/purchase-return", async (req, res) => {
  const company = companyMap[companySchema.parse(req.params.company ?? "")]; const returnKindKey = purchaseReturnKindSchema.parse(req.params.returnKind ?? ""); const input = purchaseReturnSchema.parse(req.body); const actor = getActorId(req);
  if (returnKindKey === "third-party-purchase-return") throw validationError([{ field: "kind", message: "Third-party returns must select and return purchase item lines." }]);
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
   const record = await prisma.businessRecord.create({ data: { company, kind: "PAYMENT_ENTRY", recordDate: new Date(`${input.date}T00:00:00Z`), values: { invoiceNo: input.invoiceNo, customerName, amount: money(paymentAmount), mode: input.mode, notes: input.notes }, rowCreatedUserId: actor, rowUpdatedUserId: actor } }); res.status(201).json({ data: serialize(record) });
});

businessRecordsRouter.post("/:company/third-party-payment", async (req, res) => {
  const company = companyMap[companySchema.parse(req.params.company ?? "")];
  const input = thirdPartyPaymentSchema.parse(req.body);
  const actor = getActorId(req);
  const record = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.purchaseId}))`;
    const purchase = await tx.businessRecord.findFirst({ where: { uuid: input.purchaseId, company, kind: "THIRD_PARTY_PURCHASE" } });
    if (!purchase) throw validationError([{ field: "purchaseId", message: "Third-party purchase was not found." }]);
    const purchaseValues = recordValues(purchase.values);
    const existingPayments = await tx.businessRecord.findMany({ where: { company, kind: "THIRD_PARTY_PAYMENT" }, select: { values: true } });
    const paid = existingPayments.filter((row) => recordValues(row.values).purchaseId === input.purchaseId).reduce((sum, row) => sum + amount(recordValues(row.values).amount), 0);
    const outstanding = Math.max(0, purchaseNetTotal(purchaseValues) - paid);
    const paymentAmount = amount(input.amount);
    if (paymentAmount <= 0 || paymentAmount > outstanding + .001) throw validationError([{ field: "amount", message: `Payment cannot exceed the purchase outstanding amount of ${money(outstanding)}.` }]);
    return tx.businessRecord.create({ data: { company, kind: "THIRD_PARTY_PAYMENT", recordDate: new Date(`${input.date}T00:00:00Z`), values: { purchaseId: input.purchaseId, partyId: purchaseValues.partyId ?? "", partyName: purchaseValues.partyName ?? "", billNo: purchaseValues.billNo ?? "", invoiceNo: purchaseValues.invoiceNo ?? "", amount: money(paymentAmount), mode: input.mode, notes: input.notes }, rowCreatedUserId: actor, rowUpdatedUserId: actor } });
  });
  res.status(201).json({ data: serialize(record) });
});

businessRecordsRouter.get("/:company/third-party-ledger", async (req, res) => {
  const companyKey = companySchema.parse(req.params.company ?? "");
  const company = companyMap[companyKey];
  const query = thirdPartyLedgerQuerySchema.parse(req.query);
  if (query.from > query.to) throw validationError([{ field: "from", message: "From date must be on or before To date." }]);
  const [party, profile, purchases, payments, returns] = await Promise.all([
    prisma.masterRecord.findFirst({ where: { uuid: query.partyId, kind: "THIRD_PARTY" } }),
    prisma.companyInvoiceProfile.findUnique({ where: { company } }),
    prisma.businessRecord.findMany({ where: { company, kind: "THIRD_PARTY_PURCHASE" }, orderBy: [{ recordDate: "asc" }, { rowCreatedTime: "asc" }] }),
    prisma.businessRecord.findMany({ where: { company, kind: "THIRD_PARTY_PAYMENT" }, orderBy: [{ recordDate: "asc" }, { rowCreatedTime: "asc" }] }),
    prisma.businessRecord.findMany({ where: { company, kind: "THIRD_PARTY_PURCHASE_RETURN" }, orderBy: [{ recordDate: "asc" }, { rowCreatedTime: "asc" }] }),
  ]);
  if (!party) throw notFound("Third party not found.");
  const partyValues = recordValues(party.values);
  const profileValues = recordValues(profile?.values);
  const matchingPurchases = purchases.filter((row) => {
    const values = recordValues(row.values);
    return values.partyId === query.partyId && values.mode === query.mode;
  });
  const purchasesById = new Map(matchingPurchases.map((row) => [row.uuid, row]));
  type LedgerRow = { date: string; particulars: string; credit: number; debit: number; createdAt: string; id: string };
  const ledgerRows: LedgerRow[] = [];
  for (const purchase of matchingPurchases) {
    const values = recordValues(purchase.values);
    ledgerRows.push({ date: purchase.recordDate.toISOString().slice(0, 10), particulars: `Purchase · ${values.billNo || ""}${query.mode === "GST" && values.invoiceNo ? ` / ${values.invoiceNo}` : ""}`.trim(), credit: amount(values.total), debit: 0, createdAt: purchase.rowCreatedTime.toISOString(), id: purchase.uuid });
  }
  for (const payment of payments) {
    const values = recordValues(payment.values);
    const purchase = purchasesById.get(values.purchaseId ?? "");
    if (!purchase) continue;
    ledgerRows.push({ date: payment.recordDate.toISOString().slice(0, 10), particulars: `Payment · ${values.billNo || recordValues(purchase.values).billNo || ""}${values.mode ? ` · ${values.mode}` : ""}`, credit: 0, debit: amount(values.amount), createdAt: payment.rowCreatedTime.toISOString(), id: payment.uuid });
  }
  for (const returned of returns) {
    const values = recordValues(returned.values);
    const purchase = purchasesById.get(values.originalPurchaseId ?? "");
    if (!purchase) continue;
    ledgerRows.push({ date: returned.recordDate.toISOString().slice(0, 10), particulars: `Purchase return · ${values.billNo || recordValues(purchase.values).billNo || ""}`, credit: 0, debit: amount(values.returnTotal), createdAt: returned.rowCreatedTime.toISOString(), id: returned.uuid });
  }
  const rawAdvances = Array.isArray(party.advances) ? party.advances : [];
  for (const [index, value] of rawAdvances.entries()) {
    if (typeof value !== "object" || value === null) continue;
    const advance = value as Record<string, unknown>;
    const date = typeof advance.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(advance.date) ? advance.date : "";
    const debit = amount(typeof advance.amount === "string" ? advance.amount : undefined);
    if (!date || debit <= 0) continue;
    ledgerRows.push({ date, particulars: `Advance${typeof advance.description === "string" && advance.description.trim() ? ` · ${advance.description.trim()}` : ""}`, credit: 0, debit, createdAt: `advance-${String(index).padStart(6, "0")}`, id: `advance-${index}` });
  }
  ledgerRows.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const opening = amount(partyValues.openingBalance);
  let openingBalance = opening;
  for (const row of ledgerRows) if (row.date < query.from) openingBalance += row.credit - row.debit;
  let runningBalance = openingBalance;
  let totalCredit = 0;
  let totalDebit = 0;
  const rows = ledgerRows.filter((row) => row.date >= query.from && row.date <= query.to).map((row) => {
    totalCredit += row.credit;
    totalDebit += row.debit;
    runningBalance += row.credit - row.debit;
    return { id: row.id, date: row.date, particulars: row.particulars, credit: money(row.credit), debit: money(row.debit), closingBalance: money(runningBalance) };
  });
  res.json({ data: {
    company: { name: profileValues.businessName || (companyKey === "sp-arul-baalaji-silks" ? "S P ARULBAALAJI SILK" : "SRI LAXMI TRADERS"), address: profileValues.address || "", mobile: profileValues.mobile || "" },
    party: { id: party.uuid, name: partyValues.name || "", gstin: partyValues.gstin || "", address: partyValues.address || "" },
    mode: query.mode, from: query.from, to: query.to, openingBalance: money(openingBalance), rows,
    totalCredit: money(totalCredit), totalDebit: money(totalDebit), closingBalance: money(runningBalance),
  } });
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
  const records = await prisma.$transaction((tx) => Promise.all(allocations.map((allocation) => tx.businessRecord.create({ data: { company, kind: "PAYMENT_ENTRY", recordDate: new Date(`${input.date}T00:00:00Z`), values: { invoiceNo: allocation.invoiceNo, customerName: input.customerName.trim(), amount: money(allocation.amount), mode: input.mode, notes: input.notes, allocationType: "CUSTOMER_OLDEST_FIRST" }, rowCreatedUserId: actor, rowUpdatedUserId: actor } }))));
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
  const entries = await prisma.sareeEntry.findMany({ include: { weaver: { select: { name: true, details: true } } } });
  const entry = entries.find((row) => (row.lines as Array<Record<string, unknown>>).some((line) => line.siCode === sareeCode));
  if (!entry) return res.json({ data: { sareeCode, available: false, reason: "This Saree Code was not found in Saree Entry." } });
  const [sales, returnedIds] = await Promise.all([
    prisma.businessRecord.findMany({ where: { kind: "SALES_ENTRY" }, select: { uuid: true, company: true, values: true } }),
    returnedSaleIds(),
  ]);
  const sale = sales.find((row) => recordValues(row.values).sareeCode === sareeCode && !isSaleReturned(row, returnedIds));
  if (sale) return res.json({ data: { sareeCode, available: false, reason: `This saree is already billed under ${sale.company === "SP_ARUL_BAALAJI_SILKS" ? "S P Arul Baalaji Silks" : "Sri Laxmi Traders"}.` } });
  const line = (entry.lines as Array<Record<string, unknown>>).find((row) => row.siCode === sareeCode) ?? {};
  const basePrice = Number((entry.weaver.details as Record<string, unknown>).basePrice ?? 0) || 0;
  res.json({ data: { sareeCode, available: true, description: typeof line.description === "string" ? line.description : "", qty: typeof line.qty === "string" ? line.qty : "1", weaverName: entry.weaver.name, basePrice: basePrice > 0 ? basePrice.toFixed(2) : "" } });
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
    return Promise.all(input.lines.map((line) => { const taxable = amount(line.price) * amount(line.qty) * (1 - amount(line.discountPercent) / 100); const cgstAmount = taxType === "INTRA" ? taxable * .025 : 0; const sgstAmount = taxType === "INTRA" ? taxable * .025 : 0; const igstAmount = taxType === "INTER" ? taxable * .05 : 0; return tx.businessRecord.create({ data: { company, kind: "SALES_ENTRY", recordDate: new Date(`${input.date}T00:00:00Z`), values: { customerName: input.customerName, invoiceNo, creditDays: input.creditDays, sareeCode: line.sareeCode, hsnCode: SAREE_HSN_CODE, price: line.price, marginPercent: line.marginPercent ?? "", qty: line.qty, discountPercent: line.discountPercent, taxPercent: "5", taxType, customerStateCode, sellerStateCode, cgstRate: taxType === "INTRA" ? "2.5" : "0", sgstRate: taxType === "INTRA" ? "2.5" : "0", igstRate: taxType === "INTER" ? "5" : "0", cgstAmount: money(cgstAmount), sgstAmount: money(sgstAmount), igstAmount: money(igstAmount) }, rowCreatedUserId: actor, rowUpdatedUserId: actor } }); }));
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
  if (kind === "PAYMENT_ENTRY" || kind === "THIRD_PARTY_PAYMENT") throw validationError([{ field: "kind", message: "Payments must be recorded through their payment-entry workflow." }]);
  const input = inputSchema.parse(req.body);
  if (kind === "SALES_ENTRY") await validateSale(input.values);
  const actor = getActorId(req);
  let values = kind === "THIRD_PARTY_PURCHASE" ? await validateThirdPartyPurchase(company, input.values) : input.values;
  if (kind === "THIRD_PARTY_PURCHASE") values = await allocateThirdPartyPurchaseNumbers(company, values, actor);
  const record = await prisma.businessRecord.create({ data: { company, kind, recordDate: new Date(`${input.date}T00:00:00Z`), values, rowCreatedUserId: actor, rowUpdatedUserId: actor } });
  res.status(201).json({ data: serialize(record) });
});

businessRecordsRouter.patch("/:company/:kind/:id", async (req, res) => {
  const { company, kind } = scope(req.params);
  if (kind === "SALES_ENTRY" || kind === "PAYMENT_ENTRY" || kind === "THIRD_PARTY_PAYMENT") throw validationError([{ field: "kind", message: "This saved record cannot be edited." }]);
  const input = inputSchema.parse(req.body);
  if (kind === "THIRD_PARTY_PURCHASE") {
    const [payments, source] = await Promise.all([
      prisma.businessRecord.findMany({ where: { company, kind: "THIRD_PARTY_PAYMENT" } }),
      prisma.businessRecord.findFirst({ where: { uuid: req.params.id ?? "", company, kind } }),
    ]);
    if (source && (recordValues(source.values).returned === "true" || returnedLineIndexes(recordValues(source.values)).length > 0)) throw validationError([{ field: "id", message: "A purchase with a recorded return cannot be edited." }]);
    if (source && payments.some((row) => recordValues(row.values).purchaseId === source.uuid)) throw validationError([{ field: "id", message: "A purchase with recorded payments cannot be edited." }]);
  }
  let values = kind === "THIRD_PARTY_PURCHASE" ? await validateThirdPartyPurchase(company, input.values, req.params.id ?? "", true) : input.values;
  if (kind === "THIRD_PARTY_PURCHASE") values = await allocateMissingThirdPartyLineNumbers(values, getActorId(req));
  const actor = getActorId(req);
  const result = await prisma.businessRecord.updateMany({
    where: { uuid: req.params.id ?? "", company, kind },
    data: { recordDate: new Date(`${input.date}T00:00:00Z`), values, rowUpdatedUserId: actor },
  });
  if (!result.count) throw notFound("Business record not found.");
  const record = await prisma.businessRecord.findUniqueOrThrow({ where: { uuid: req.params.id ?? "" } });
  res.json({ data: serialize(record) });
});

businessRecordsRouter.delete("/:company/:kind/:id", async (req, res) => {
  const { company, kind } = scope(req.params);
  if (kind === "SALES_ENTRY" || kind === "PAYMENT_ENTRY" || kind === "THIRD_PARTY_PAYMENT") throw validationError([{ field: "kind", message: "This saved record cannot be deleted." }]);
  if (kind === "THIRD_PARTY_PURCHASE") {
    const record = await prisma.businessRecord.findFirst({ where: { uuid: req.params.id ?? "", company, kind } });
    if (record && (recordValues(record.values).returned === "true" || returnedLineIndexes(recordValues(record.values)).length > 0)) throw validationError([{ field: "id", message: "This purchase has a recorded return and cannot be deleted." }]);
    const payments = await prisma.businessRecord.findMany({ where: { company, kind: "THIRD_PARTY_PAYMENT" } });
    if (payments.some((row) => recordValues(row.values).purchaseId === req.params.id)) throw validationError([{ field: "id", message: "This purchase has recorded payments and cannot be deleted." }]);
  }
  const deleted = await prisma.businessRecord.deleteMany({ where: { uuid: req.params.id ?? "", company, kind } });
  if (!deleted.count) throw notFound("Business record not found.");
  res.status(204).end();
});
