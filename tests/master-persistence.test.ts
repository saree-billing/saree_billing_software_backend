import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { env } from "../src/config/env.js";
import { signSessionToken } from "../src/middleware/auth.js";

describe("persistent masters and saree entries", () => {
  const app = createApp();
  const userId = randomUUID();
  const weaverId = randomUUID();
  const createdMasters: string[] = [];
  const createdEntries: string[] = [];
  let cookie: string;
  beforeAll(async () => {
    await prisma.adminUser.create({ data: { uuid: userId, username: `test-${userId}`, passwordHash: "unused" } });
    await prisma.weaver.create({ data: { uuid: weaverId, name: "Test weaver", displayId: `test-${weaverId}`, sequenceNumber: -Math.floor(Math.random() * 1000000000) - 1 } });
    cookie = `${env.SESSION_COOKIE_NAME}=${signSessionToken({ id: userId, username: `test-${userId}` })}`;
  });
  afterAll(async () => {
    await prisma.sareeEntry.deleteMany({ where: { uuid: { in: createdEntries } } });
    await prisma.masterRecord.deleteMany({ where: { uuid: { in: createdMasters } } });
    await prisma.weaver.deleteMany({ where: { uuid: weaverId } });
    await prisma.adminUser.deleteMany({ where: { uuid: userId } });
    await prisma.$disconnect();
  });
  it("saves, reads and updates master fields and advance rows", async () => {
    const body = { values: { name: "Test customer", state: "Tamil Nadu", gstin: "test", address: "test", stateCode: "33", openingBalance: "12.50" }, advances: [{ id: "a", date: "2026-12-12", amount: "5.00", description: "advance" }] };
    const created = await request(app).post("/api/v1/masters/customer").set("Cookie", cookie).send(body).expect(201);
    const id = created.body.data.id as string;
    createdMasters.push(id);
    expect(created.body.data.advances).toEqual(body.advances);
    const updated = await request(app).patch(`/api/v1/masters/customer/${id}`).set("Cookie", cookie).send({ ...body, values: { ...body.values, name: "Updated" } }).expect(200);
    expect(updated.body.data.values.name).toBe("Updated");
    const list = await request(app).get("/api/v1/masters/customer").set("Cookie", cookie).expect(200);
    expect(list.body.data.find((item: { id: string }) => item.id === id).advances).toEqual(body.advances);
    await request(app).delete(`/api/v1/masters/customer/${id}`).set("Cookie", cookie).expect(204);
  });
  it("persists weaver details and saree entry lines", async () => {
    const details = { shortCode: "W", state: "Tamil Nadu" };
    const advances = [{ id: "a", date: "", amount: "0.00", description: "" }];
    const updated = await request(app).patch(`/api/v1/weavers/${weaverId}`).set("Cookie", cookie).send({ name: "Test weaver", details, advances }).expect(200);
    expect(updated.body.data.details).toEqual(details);
    const lines = [{ id: "1", siCode: "001", refCode: "1", description: "Kanchipuram silk", qty: "2", image: { name: "test.png", data: "data:image/png;base64,aGVsbG8=" } }];
    const created = await request(app).post("/api/v1/saree-entries").set("Cookie", cookie).send({ weaverId, date: "2026-12-12", lines }).expect(201);
    const id = created.body.data[0].id as string;
    createdEntries.push(id);
    const fetched = await request(app).get(`/api/v1/saree-entries/${id}`).set("Cookie", cookie).expect(200);
    expect(fetched.body.data.lines[0]).toMatchObject({
      id: "1",
      refCode: "1",
      description: "Kanchipuram silk",
      qty: "2",
    });
    expect(fetched.body.data.lines[0].siCode).toMatch(/^\d{4}$/);
    await request(app).delete(`/api/v1/saree-entries/${id}`).set("Cookie", cookie).expect(204);
  });
  it("allows same-named purchase items when their brand or tax identity differs", async () => {
    const suffix = userId.slice(0, 8);
    const brand = await request(app).post("/api/v1/masters/brand").set("Cookie", cookie).send({ values: { name: `Ledger brand ${suffix}` }, advances: [] }).expect(201);
    createdMasters.push(brand.body.data.id);
    const item = (hsn: string) => ({ values: { name: `Yellow Touch ${suffix}`, brandId: brand.body.data.id, hsn, gstRate: "5" }, advances: [] });
    const first = await request(app).post("/api/v1/masters/purchase-item").set("Cookie", cookie).send(item("56050020")).expect(201);
    createdMasters.push(first.body.data.id);
    const second = await request(app).post("/api/v1/masters/purchase-item").set("Cookie", cookie).send(item("50072010")).expect(201);
    createdMasters.push(second.body.data.id);
    await request(app).post("/api/v1/masters/purchase-item").set("Cookie", cookie).send(item("56050020")).expect(400);
  });
  it("permits only one active financial year", async () => {
    const existing = await prisma.masterRecord.findFirst({ where: { kind: "FINANCIAL_YEAR", values: { path: ["isActive"], equals: "true" } } });
    if (existing) return; // Do not change an existing test-schema year.
    const year = (label: string) => ({ values: { label, startDate: "2026-04-01", endDate: "2027-03-31", isActive: "true" }, advances: [] });
    const first = await request(app).post("/api/v1/masters/financial-year").set("Cookie", cookie).send(year("first")).expect(201);
    createdMasters.push(first.body.data.id);
    const second = await request(app).post("/api/v1/masters/financial-year").set("Cookie", cookie).send(year("second")).expect(201);
    createdMasters.push(second.body.data.id);
    const rows = await request(app).get("/api/v1/masters/financial-year").set("Cookie", cookie).expect(200);
    expect(rows.body.data.find((item: { id: string }) => item.id === first.body.data.id).values.isActive).toBe("false");
    expect(rows.body.data.find((item: { id: string }) => item.id === second.body.data.id).values.isActive).toBe("true");
  });
  it("accepts the financial-year form payload and explains reversed dates", async () => {
    const values = { label: "2026-2027", startDate: "2026-04-01", endDate: "2027-03-31", isActive: "false" };
    const invalid = await request(app).post("/api/v1/masters/financial-year").set("Cookie", cookie).send({ values: { ...values, endDate: "2025-03-31" }, advances: [] }).expect(400);
    expect(invalid.body.error.details).toEqual([{ field: "endDate", message: "End date must be on or after the start date." }]);
    const created = await request(app).post("/api/v1/masters/financial-year").set("Cookie", cookie).send({ values, advances: [] }).expect(201);
    createdMasters.push(created.body.data.id);
    expect(created.body.data.values).toEqual(values);
  });
});
