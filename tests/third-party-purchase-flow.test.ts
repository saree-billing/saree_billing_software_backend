import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { env } from "../src/config/env.js";
import { signSessionToken } from "../src/middleware/auth.js";

describe("third-party purchase flow", () => {
  const app = createApp();
  const companyPath = "sri-laxmi-traders";
  const userId = randomUUID();
  const createdMasters: string[] = [];
  const createdRecords: string[] = [];
  let cookie: string;
  let partyId = "";
  let itemId = "";

  beforeAll(async () => {
    await prisma.adminUser.create({ data: { uuid: userId, username: `third-party-test-${userId}`, passwordHash: "unused" } });
    cookie = `${env.SESSION_COOKIE_NAME}=${signSessionToken({ id: userId, username: `third-party-test-${userId}` })}`;
    const profile = await prisma.companyInvoiceProfile.upsert({
      where: { company: "SRI_LAXMI_TRADERS" },
      create: { company: "SRI_LAXMI_TRADERS", values: { stateCode: "33", gstin: "33TEST" }, rowCreatedUserId: userId, rowUpdatedUserId: userId },
      update: { values: { stateCode: "33", gstin: "33TEST" }, rowUpdatedUserId: userId },
    });
    void profile;
    const party = await prisma.masterRecord.create({ data: { kind: "THIRD_PARTY", values: { name: "Test third party", stateCode: "33", gstin: "33PARTY", openingBalance: "0.00" }, advances: [], rowCreatedUserId: userId, rowUpdatedUserId: userId } });
    partyId = party.uuid; createdMasters.push(party.uuid);
    const brand = await prisma.masterRecord.create({ data: { kind: "BRAND", values: { name: "Test brand" }, advances: [], rowCreatedUserId: userId, rowUpdatedUserId: userId } });
    createdMasters.push(brand.uuid);
    const item = await prisma.masterRecord.create({ data: { kind: "PURCHASE_ITEM", values: { name: "Test saree item", brandId: brand.uuid, hsn: "50072010", gstRate: "5" }, advances: [], rowCreatedUserId: userId, rowUpdatedUserId: userId } });
    itemId = item.uuid; createdMasters.push(item.uuid);
  });

  afterAll(async () => {
    await prisma.businessRecord.deleteMany({ where: { uuid: { in: createdRecords } } });
    await prisma.masterRecord.deleteMany({ where: { uuid: { in: createdMasters } } });
    await prisma.companyInvoiceProfile.deleteMany({ where: { company: "SRI_LAXMI_TRADERS" } });
    await prisma.adminUser.deleteMany({ where: { uuid: userId } });
    await prisma.$disconnect();
  });

  it("saves catalog-backed GST lines, partial returns, payments and outstanding balance", async () => {
    const lines = [
      { siCode: "", refCode: "", brand: "Test brand", brandId: "", item: "Test saree item", itemId, hsn: "", gstRate: "5", price: "100.00", discount: "0.00", qty: "1", image: "" },
      { siCode: "TP-002", refCode: "2", brand: "Test brand", brandId: "", item: "Test saree item", itemId, hsn: "", gstRate: "5", price: "50.00", discount: "0.00", qty: "1", image: "" },
    ];
    const created = await request(app).post(`/api/v1/business-records/${companyPath}/third-party-purchase`).set("Cookie", cookie).send({ date: "2026-12-31", values: { mode: "GST", partyId, partyName: "client-supplied", billNo: "TP-TEST-001", invoiceNo: "SUP-001", creditDays: "0", lines: JSON.stringify(lines) } }).expect(201);
    const purchase = created.body.data as { id: string; values: Record<string, string> };
    createdRecords.push(purchase.id);
    expect(purchase.values.partyName).toBe("Test third party");
    expect(purchase.values.billNo).toMatch(/^TPB-\d{6}$/);
    expect(purchase.values.total).toBe("157.50");
    expect(JSON.parse(purchase.values.lines)[0]).toMatchObject({ siCode: expect.stringMatching(/^TPSI-\d{6}$/), refCode: expect.stringMatching(/^TPB-\d{6}-01$/), hsn: "50072010", cgstAmount: "2.50", sgstAmount: "2.50", igstAmount: "0.00", netTotal: "105.00" });

    const returned = await request(app).post(`/api/v1/business-records/${companyPath}/third-party-purchase-return/lines`).set("Cookie", cookie).send({ purchaseId: purchase.id, lineIndexes: [0], reason: "Defective item" }).expect(201);
    createdRecords.push(returned.body.data.id);
    expect(returned.body.data.values.returnTotal).toBe("105.00");
    const afterReturn = await prisma.businessRecord.findUniqueOrThrow({ where: { uuid: purchase.id } });
    expect((afterReturn.values as Record<string, string>).returned).toBe("false");
    expect((afterReturn.values as Record<string, string>).returnedLineIndexes).toBe("[0]");

    const payment = await request(app).post(`/api/v1/business-records/${companyPath}/third-party-payment`).set("Cookie", cookie).send({ purchaseId: purchase.id, date: "2026-12-31", amount: "30.00", mode: "UPI", notes: "Part payment" }).expect(201);
    createdRecords.push(payment.body.data.id);
    await request(app).post(`/api/v1/business-records/${companyPath}/third-party-payment`).set("Cookie", cookie).send({ purchaseId: purchase.id, date: "2026-12-31", amount: "23.00", mode: "Cash", notes: "Over outstanding" }).expect(400);
    await request(app).patch(`/api/v1/business-records/${companyPath}/third-party-purchase/${purchase.id}`).set("Cookie", cookie).send({ date: "2026-12-31", values: { mode: "GST", partyId, billNo: "TP-TEST-001", invoiceNo: "SUP-001", lines: JSON.stringify(lines) } }).expect(400);

    const ledger = await request(app).get(`/api/v1/business-records/${companyPath}/third-party-payment`).set("Cookie", cookie).expect(200);
    expect(ledger.body.data.some((row: { id: string }) => row.id === payment.body.data.id)).toBe(true);

    const statement = await request(app).get(`/api/v1/business-records/${companyPath}/third-party-ledger`).query({ partyId, mode: "GST", from: "2026-12-01", to: "2026-12-31" }).set("Cookie", cookie).expect(200);
    expect(statement.body.data).toMatchObject({ openingBalance: "0.00", totalCredit: "157.50", totalDebit: "135.00", closingBalance: "22.50" });
    expect(statement.body.data.rows).toHaveLength(3);
  });
});
