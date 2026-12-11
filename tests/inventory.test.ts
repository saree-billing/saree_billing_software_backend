import { beforeAll, describe, expect, it } from "vitest";
import { createWeaver, loginAgent, MONEY_PATTERN, resetDatabase } from "./helpers.js";

beforeAll(async () => {
  await resetDatabase();
});

describe("INVENTORY", () => {
  it("allocates S00 for the first saree and links the active weaver", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Inventory Weaver");

    const created = await agent.post("/api/v1/inventory").send({
      name: "Kanchipuram silk",
      hsnCode: "50072010",
      amount: "14000",
      weaverId: weaver.id,
    }).expect(201);

    expect(created.body.data.displayId).toBe("S00");
    expect(created.body.data.weaver.displayId).toBe(weaver.displayId);
    expect(created.body.data.weaver.name).toBe("Inventory Weaver");
    expect(created.body.data.amount).toBe("14000.00");
    expect(created.body.data.amount).toMatch(MONEY_PATTERN);
  });

  it("preserves HSN leading zeros exactly", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "HSN Weaver");

    const created = await agent.post("/api/v1/inventory").send({
      name: "Zero-padded saree",
      hsnCode: "05007201",
      amount: "500.5",
      weaverId: weaver.id,
    }).expect(201);

    expect(created.body.data.hsnCode).toBe("05007201");
    expect(created.body.data.amount).toBe("500.50");

    // Reload from the API to prove it round-trips (not just echoed back).
    const reloaded = await agent
      .get(`/api/v1/inventory/${created.body.data.id}`)
      .expect(200);
    expect(reloaded.body.data.hsnCode).toBe("05007201");
  });

  it("rejects negative, blank and non-numeric amounts with 400", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Validation Weaver");

    for (const amount of ["-1", "", "   ", "abc", "NaN"]) {
      const response = await agent
        .post("/api/v1/inventory")
        .send({ name: "Bad amount", hsnCode: "50072010", amount, weaverId: weaver.id })
        .expect(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }

    const missingName = await agent
      .post("/api/v1/inventory")
      .send({ name: "", hsnCode: "50072010", amount: "10", weaverId: weaver.id })
      .expect(400);
    expect(missingName.body.error.code).toBe("VALIDATION_ERROR");

    const oversizedName = await agent
      .post("/api/v1/inventory")
      .send({ name: "x".repeat(201), hsnCode: "50072010", amount: "10", weaverId: weaver.id })
      .expect(400);
    expect(oversizedName.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("requires an ACTIVE weaver: an archived weaver is rejected", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Soon Archived");

    await agent.delete(`/api/v1/weavers/${weaver.id}`).expect(200);

    const response = await agent
      .post("/api/v1/inventory")
      .send({ name: "Orphan attempt", hsnCode: "50072010", amount: "10", weaverId: weaver.id })
      .expect(400);

    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    const fields = (response.body.error.details ?? []).map(
      (detail: { field: string }) => detail.field,
    );
    expect(fields).toContain("weaverId");

    // A non-uuid weaverId is also a validation error, not a 500.
    await agent
      .post("/api/v1/inventory")
      .send({ name: "Bad id", hsnCode: "50072010", amount: "10", weaverId: "nope" })
      .expect(400);
  });

  it("list includes the weaver, supports search and pagination", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "List Weaver");

    const created = await agent.post("/api/v1/inventory").send({
      name: "Searchable saree",
      hsnCode: "05007999",
      amount: "9999",
      weaverId: weaver.id,
    }).expect(201);

    const list = await agent.get("/api/v1/inventory?status=active&pageSize=100").expect(200);
    const match = list.body.data.find(
      (item: { id: string }) => item.id === created.body.data.id,
    );
    expect(match).toBeDefined();
    expect(match.weaver.displayId).toBe(weaver.displayId);

    const byHsn = await agent.get("/api/v1/inventory?search=05007999").expect(200);
    expect(byHsn.body.data.some((item: { id: string }) => item.id === created.body.data.id)).toBe(
      true,
    );

    const paged = await agent.get("/api/v1/inventory?page=1&pageSize=1").expect(200);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.meta.pageSize).toBe(1);
  });
});
