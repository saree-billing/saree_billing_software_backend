import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { isUuid } from "../lib/ids.js";
import { notFound, validationError } from "../lib/errors.js";
import { allocateSequenceRange, formatSareeSiCode } from "../lib/sequences.js";
import { getActorId } from "../middleware/auth.js";

const line = z.object({ id: z.string().max(100), siCode: z.string().max(100), refCode: z.string().max(100), description: z.string().max(500), qty: z.string().regex(/^[1-9]\d{0,8}$/), image: z.object({ name: z.string().max(255), data: z.string().max(700000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/) }).nullable() });
const schema = z.object({ weaverId: z.uuid(), date: z.iso.date(), lines: z.array(line).min(1).max(20) });
function serialize(row: { uuid: string; weaverId: string; entryDate: Date; lines: unknown; rowCreatedTime: Date; weaver: { name: string } }) {
  const lines = row.lines as Array<{ siCode: string; image: unknown }>;
  const date = row.entryDate.toISOString().slice(0, 10).split("-").reverse().join("-");
  return { id: row.uuid, weaverId: row.weaverId, weaverName: row.weaver.name, date, siCodes: lines.map((item) => item.siCode).filter(Boolean).join(", ") || "—", lineCount: lines.length, imageCount: lines.filter((item) => item.image).length, createdAt: row.rowCreatedTime.getTime() };
}
export const sareeEntriesRouter = Router();
sareeEntriesRouter.get("/", async (_req, res) => {
  const entries = await prisma.sareeEntry.findMany({ include: { weaver: { select: { name: true } } }, orderBy: { rowCreatedTime: "desc" }, take: 1000 });
  res.json({ data: entries.map(serialize) });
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
  const lines = (entry.lines as Array<Record<string, unknown>>).map((line) => ({
    ...line,
    description: typeof line.description === "string"
      ? line.description
      : [line.brandName, line.itemName].filter((value): value is string => typeof value === "string" && value.length > 0).join(" "),
  }));
  res.json({ data: { ...serialize(entry), lines } });
});
sareeEntriesRouter.post("/", async (req, res) => {
  const input = schema.parse(req.body);
  const weaver = await prisma.weaver.findFirst({ where: { uuid: input.weaverId, status: "ACTIVE" } });
  if (!weaver) throw notFound("Active weaver not found.");
  const actor = getActorId(req);
  const entries = await prisma.$transaction(async (tx) => {
    const firstSiCode = await allocateSequenceRange(tx, "SAREE_SI", input.lines.length, actor);
    const lines = input.lines.map((line, index) => ({
      ...line,
      siCode: formatSareeSiCode(firstSiCode + index),
      refCode: "1",
    }));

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
