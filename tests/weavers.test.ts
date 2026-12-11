import { beforeAll, describe, expect, it } from "vitest";
import { loginAgent, resetDatabase, UUID_PATTERN } from "./helpers.js";

beforeAll(async () => {
  await resetDatabase();
});

describe("WEAVERS", () => {
  it("allocates W00 then W01 for the first two weavers", async () => {
    const agent = await loginAgent();

    const first = await agent.post("/api/v1/weavers").send({ name: "First Weaver" }).expect(201);
    expect(first.body.data.displayId).toBe("W00");
    expect(first.body.data.status).toBe("ACTIVE");
    expect(first.body.data.id).toMatch(UUID_PATTERN);

    const second = await agent.post("/api/v1/weavers").send({ name: "Second Weaver" }).expect(201);
    expect(second.body.data.displayId).toBe("W01");
  });

  it("rename changes the name but the displayId is immutable", async () => {
    const agent = await loginAgent();
    const created = await agent.post("/api/v1/weavers").send({ name: "Rename Me" }).expect(201);

    const renamed = await agent
      .patch(`/api/v1/weavers/${created.body.data.id}`)
      .send({ name: "Renamed Weaver", displayId: "W999", sequenceNumber: 999 })
      .expect(200);

    expect(renamed.body.data.name).toBe("Renamed Weaver");
    expect(renamed.body.data.displayId).toBe(created.body.data.displayId);
    // Unknown/immutable fields must not be mass-assignable.
    expect(renamed.body.data).not.toHaveProperty("sequenceNumber");
  });

  it("archive marks the weaver ARCHIVED, keeps it retrievable and is idempotent", async () => {
    const agent = await loginAgent();
    const created = await agent.post("/api/v1/weavers").send({ name: "Archive Me" }).expect(201);

    const archived = await agent.delete(`/api/v1/weavers/${created.body.data.id}`).expect(200);
    expect(archived.body.data.status).toBe("ARCHIVED");
    expect(archived.body.data.displayId).toBe(created.body.data.displayId);

    // Still retrievable -> history references are never orphaned.
    const fetched = await agent.get(`/api/v1/weavers/${created.body.data.id}`).expect(200);
    expect(fetched.body.data.status).toBe("ARCHIVED");

    // Archiving again must not fail.
    const again = await agent.delete(`/api/v1/weavers/${created.body.data.id}`).expect(200);
    expect(again.body.data.status).toBe("ARCHIVED");
  });

  it("list supports status filter, search and pagination with deterministic displayId order", async () => {
    const agent = await loginAgent();
    const alpha = await agent.post("/api/v1/weavers").send({ name: "Alpha Saree House" }).expect(201);
    const beta = await agent.post("/api/v1/weavers").send({ name: "Beta Handlooms" }).expect(201);
    await agent.post("/api/v1/weavers").send({ name: "Gamma Silks" }).expect(201);

    const active = await agent.get("/api/v1/weavers?status=active&pageSize=100").expect(200);
    const activeIds = active.body.data.map((weaver: { displayId: string }) => weaver.displayId);
    expect(activeIds).toContain(alpha.body.data.displayId);
    expect(activeIds).toContain(beta.body.data.displayId);
    // Deterministic ascending displayId order.
    expect([...activeIds]).toEqual([...activeIds].sort());

    const searched = await agent.get("/api/v1/weavers?search=Alpha").expect(200);
    expect(searched.body.data).toHaveLength(1);
    expect(searched.body.data[0].displayId).toBe(alpha.body.data.displayId);

    const searchedByDisplay = await agent
      .get(`/api/v1/weavers?search=${alpha.body.data.displayId}`)
      .expect(200);
    expect(searchedByDisplay.body.data[0].id).toBe(alpha.body.data.id);

    await agent.delete(`/api/v1/weavers/${beta.body.data.id}`).expect(200);

    const activeAfter = await agent.get("/api/v1/weavers?status=active&pageSize=100").expect(200);
    const activeAfterIds = activeAfter.body.data.map((weaver: { id: string }) => weaver.id);
    expect(activeAfterIds).not.toContain(beta.body.data.id);

    const archived = await agent.get("/api/v1/weavers?status=archived").expect(200);
    const archivedIds = archived.body.data.map((weaver: { id: string }) => weaver.id);
    expect(archivedIds).toContain(beta.body.data.id);

    // Pagination metadata is consistent (pageSize 1).
    const paged = await agent.get("/api/v1/weavers?status=all&page=1&pageSize=1").expect(200);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.meta.pageSize).toBe(1);
    expect(paged.body.meta.total).toBeGreaterThan(1);
    expect(paged.body.meta.totalPages).toBe(paged.body.meta.total);
  });

  it("rejects a blank name with 400 and returns 404 for an unknown or malformed id", async () => {
    const agent = await loginAgent();

    const blank = await agent.post("/api/v1/weavers").send({ name: "   " }).expect(400);
    expect(blank.body.error.code).toBe("VALIDATION_ERROR");

    await agent.get("/api/v1/weavers/not-a-uuid").expect(404);

    const unknownAgent = await loginAgent();
    await unknownAgent
      .patch("/api/v1/weavers/00000000-0000-4000-8000-000000000000")
      .send({ name: "Ghost" })
      .expect(404);
  });
});
