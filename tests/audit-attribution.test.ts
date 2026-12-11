import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import { createInventory, createWeaver, loginAgent, resetDatabase, sampleBillPayload } from "./helpers.js";

beforeAll(async () => {
  await resetDatabase();
});

describe("AUDIT-02/03 actor attribution", () => {
  it("stamps the acting admin when inventory is created and when a weaver is archived", async () => {
    const agent = await loginAgent();
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { username: "admin" } });

    const weaver = await createWeaver(agent, "Attribution Weaver");
    const inventory = await createInventory(agent, {
      name: "Attribution Saree",
      hsnCode: "50072010",
      amount: "100",
      weaverId: weaver.id,
    });

    const inventoryRow = await prisma.inventoryItem.findUniqueOrThrow({
      where: { uuid: inventory.id },
    });
    expect(inventoryRow.rowCreatedUserId).toBe(admin.uuid);
    expect(inventoryRow.rowUpdatedUserId).toBe(admin.uuid);
    expect(inventoryRow.rowCreatedTime).toBeInstanceOf(Date);

    const before = await prisma.weaver.findUniqueOrThrow({ where: { uuid: weaver.id } });
    await agent.delete(`/api/v1/weavers/${weaver.id}`).expect(200);
    const after = await prisma.weaver.findUniqueOrThrow({ where: { uuid: weaver.id } });

    expect(after.rowCreatedUserId).toBe(admin.uuid);
    expect(after.rowUpdatedUserId).toBe(admin.uuid);
    expect(after.rowUpdatedTime.getTime()).toBeGreaterThanOrEqual(before.rowUpdatedTime.getTime());
  });

  it("stamps the acting admin on bill and bill-item creation", async () => {
    const agent = await loginAgent();
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { username: "admin" } });

    const created = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload())
      .expect(201);

    const bill = await prisma.bill.findUniqueOrThrow({
      where: { uuid: created.body.data.id },
      include: { items: true },
    });

    expect(bill.rowCreatedUserId).toBe(admin.uuid);
    expect(bill.rowUpdatedUserId).toBe(admin.uuid);
    expect(bill.items.length).toBe(7);
    for (const item of bill.items) {
      expect(item.rowCreatedUserId).toBe(admin.uuid);
      expect(item.rowUpdatedUserId).toBe(admin.uuid);
    }
  });

  it("seeded/system rows may carry null audit users without crashing the API", async () => {
    const accounts = await prisma.billingAccount.findMany();
    expect(accounts.length).toBe(2);

    const agent = await loginAgent();
    const list = await agent.get("/api/v1/billing-accounts").expect(200);
    expect(list.body.data).toHaveLength(accounts.length);
  });
});
