import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { createWeaver, loginAgent } from "./helpers.js";

describe("immutable sales and separate return documents", () => {
  let agent: Awaited<ReturnType<typeof loginAgent>>;
  let weaverId = "";
  const createdRecordIds: string[] = [];
  const createdMasterIds: string[] = [];
  let originalProfile: Record<string, string> | null = null;
  let profileExisted = false;

  beforeAll(async () => {
    agent = await loginAgent();
    const weaver = await createWeaver(agent, `Sales Return Guard ${Date.now()}`);
    weaverId = weaver.id;
    const existingProfile = await prisma.companyInvoiceProfile.findUnique({ where: { company: "SP_ARUL_BAALAJI_SILKS" } });
    profileExisted = Boolean(existingProfile);
    originalProfile = existingProfile ? (existingProfile.values as Record<string, string>) : null;
  });

  afterAll(async () => {
    if (profileExisted && originalProfile) {
      await prisma.companyInvoiceProfile.update({ where: { company: "SP_ARUL_BAALAJI_SILKS" }, data: { values: originalProfile } });
    } else if (!profileExisted) {
      await prisma.companyInvoiceProfile.deleteMany({ where: { company: "SP_ARUL_BAALAJI_SILKS" } });
    }
    await prisma.businessRecord.deleteMany({ where: { uuid: { in: createdRecordIds } } });
    await prisma.masterRecord.deleteMany({ where: { uuid: { in: createdMasterIds } } });
    if (weaverId) {
      await prisma.sareeEntry.deleteMany({ where: { weaverId } });
      await prisma.weaver.deleteMany({ where: { uuid: weaverId } });
    }
    await prisma.$disconnect();
  });

  it("keeps the original sale and report lines intact when one saree is returned", async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const customerName = `Immutable Customer ${stamp}`;
    const existingProfile = await prisma.companyInvoiceProfile.findUnique({ where: { company: "SP_ARUL_BAALAJI_SILKS" } });
    const profileValues = { ...((existingProfile?.values as Record<string, string>) ?? {}), gstin: "33AHYPA6467C1Z9", stateCode: "33" };
    await agent.patch("/api/v1/company-invoice-profiles/sp-arul-baalaji-silks").send({ values: profileValues }).expect(200);

    const customer = await agent.post("/api/v1/masters/customer").send({
      values: { name: customerName, state: "Tamil Nadu", gstin: "33AAAPU5186F1ZN", address: "Test address", stateCode: "33", openingBalance: "0.00" },
      advances: [],
    }).expect(201);
    createdMasterIds.push(customer.body.data.id);

    const codes: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const created = await agent.post("/api/v1/saree-entries").send({
        weaverId,
        date: "2026-12-20",
        lines: [{ id: `line-${stamp}-${index}`, siCode: "0", refCode: "1", description: "Kanchipuram silk", qty: "1", image: null }],
      }).expect(201);
      codes.push(String(created.body.data[0].siCodes).trim());
    }

    const saleResponse = await agent.post("/api/v1/business-records/sp-arul-baalaji-silks/sales-entry/pos").send({
      date: "2026-12-20",
      customerName,
      creditDays: "0",
      lines: codes.map((sareeCode) => ({ sareeCode, price: "12000", qty: "1", discountPercent: "1", taxPercent: "5" })),
    }).expect(201);
    const saleRecords = saleResponse.body.data as Array<{ id: string; values: Record<string, string> }>;
    expect(saleRecords).toHaveLength(4);
    createdRecordIds.push(...saleRecords.map((record) => record.id));
    const invoiceNo = saleRecords[0]!.values.invoiceNo;
    const originals = new Map(saleRecords.map((record) => [record.id, JSON.stringify(record.values)]));
    const returnedSale = saleRecords[1]!;

    const returnResponse = await agent.post("/api/v1/business-records/sp-arul-baalaji-silks/return-credit-debit-note/return").send({
      saleRecordIds: [returnedSale.id],
      reason: "Size issue",
    }).expect(201);
    createdRecordIds.push(...returnResponse.body.data.map((record: { id: string }) => record.id));
    expect(returnResponse.body.data[0].values.originalSaleId).toBe(returnedSale.id);

    const listed = await agent.get("/api/v1/business-records/sp-arul-baalaji-silks/sales-entry").expect(200);
    const billLines = listed.body.data.filter((record: { values: Record<string, string> }) => record.values.invoiceNo === invoiceNo);
    expect(billLines).toHaveLength(4);
    for (const line of billLines as Array<{ id: string; values: Record<string, string> }>) {
      expect(JSON.stringify(line.values)).toBe(originals.get(line.id));
    }
    expect(billLines.map((line: { values: Record<string, string> }) => line.values.sareeCode).sort()).toEqual([...codes].sort());

    const lookup = await agent.get(`/api/v1/business-records/sp-arul-baalaji-silks/return-credit-debit-note/lookup?query=${encodeURIComponent(invoiceNo)}`).expect(200);
    expect(lookup.body.data).toHaveLength(3);
    expect(lookup.body.data.some((row: { id: string }) => row.id === returnedSale.id)).toBe(false);

    await agent.post("/api/v1/business-records/sp-arul-baalaji-silks/return-credit-debit-note/return").send({
      saleRecordIds: [returnedSale.id],
      reason: "Duplicate",
    }).expect(400);

    const inventory = await agent.get("/api/v1/saree-inventory").expect(200);
    const returnedCode = returnedSale.values.sareeCode;
    const activeCode = saleRecords[0]!.values.sareeCode;
    expect(inventory.body.data.find((row: { sareeCode: string }) => row.sareeCode === returnedCode)?.status).toBe("AVAILABLE");
    expect(inventory.body.data.find((row: { sareeCode: string }) => row.sareeCode === activeCode)?.status).toBe("SOLD");

    const entries = await agent.get("/api/v1/saree-entries").expect(200);
    expect(entries.body.data.find((row: { siCodes: string }) => row.siCodes === returnedCode)?.status).toBe("AVAILABLE");
    const soldEntry = entries.body.data.find((row: { siCodes: string }) => row.siCodes === activeCode);
    const detail = await agent.get(`/api/v1/saree-entries/${soldEntry.id}`).expect(200);
    expect(detail.body.data.inventory[0].status).toBe("SOLD");
    expect(detail.body.data.activityLog.some((event: { event: string }) => event.event === "SOLD")).toBe(true);
  });
});
