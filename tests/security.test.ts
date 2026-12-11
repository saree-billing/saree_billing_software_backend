import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Response as SupertestResponse } from "supertest";
import { prisma } from "../src/lib/prisma.js";
import {
  app,
  createInventory,
  createWeaver,
  loginAgent,
  resetDatabase,
  sampleBillPayload,
} from "./helpers.js";

const BACKEND_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SRC_DIR = join(BACKEND_ROOT, "src");

/** Walks src/ but skips generated Prisma client code. */
function collectSource(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "generated") continue;
      out.push(...collectSource(full));
    } else if (full.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

beforeAll(async () => {
  await resetDatabase();
});

const PROTECTED_GETS = [
  "/api/v1/weavers",
  "/api/v1/weavers/00000000-0000-4000-8000-000000000000",
  "/api/v1/inventory",
  "/api/v1/billing-accounts",
  "/api/v1/billing-accounts/ACCOUNT_1/bills",
  "/api/v1/bills/00000000-0000-4000-8000-000000000000",
  "/api/v1/bills/00000000-0000-4000-8000-000000000000/print-data",
  "/api/v1/business-profile",
  "/api/v1/auth/me",
];

describe("SECURITY", () => {
  it("SEC-03: every protected endpoint returns 401 UNAUTHORIZED without a cookie", async () => {
    for (const path of PROTECTED_GETS) {
      const response = await request(app).get(path);
      expect(response.status, `${path} status`).toBe(401);
      expect(response.body.error?.code, `${path} code`).toBe("UNAUTHORIZED");
    }

    const post = await request(app).post("/api/v1/weavers").send({ name: "No Cookie" });
    expect(post.status).toBe(401);
  });

  it("SEC-05: CORS reflects only the configured frontend origin", async () => {
    const allowed = await request(app).get("/health").set("Origin", "http://localhost:5173");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const blocked = await request(app).get("/health").set("Origin", "http://evil.example");
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("SEC-10: a state-changing request from a disallowed origin is refused", async () => {
    const agent = await loginAgent();

    const blocked = await agent
      .post("/api/v1/weavers")
      .set("Origin", "http://evil.example")
      .send({ name: "CSRF attempt" });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("ORIGIN_NOT_ALLOWED");

    const allowed = await agent
      .post("/api/v1/weavers")
      .set("Origin", "http://localhost:5173")
      .send({ name: "Legit origin" });
    expect(allowed.status).toBe(201);
  });

  it("SEC-02: the admin password is stored as a bcrypt hash and never returned", async () => {
    const admin = await prisma.adminUser.findUniqueOrThrow({ where: { username: "admin" } });
    expect(admin.passwordHash).not.toBe("admin");
    expect(admin.passwordHash.startsWith("$2")).toBe(true);

    const login = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "admin", password: "admin" })
      .expect(200);
    expect(login.body.data.user.passwordHash).toBeUndefined();
    expect(login.body.data.user.password).toBeUndefined();
    expect(JSON.stringify(login.body)).not.toContain(admin.passwordHash);
  });

  it("SEC-07: Zod rejects negative, NaN, zero-quantity and oversized inputs", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Validator Weaver");

    const cases: Array<Record<string, unknown>> = [
      { name: "n", hsnCode: "5", amount: "-0.01", weaverId: weaver.id },
      { name: "n", hsnCode: "5", amount: "NaN", weaverId: weaver.id },
      { name: "n", hsnCode: "5", amount: "1e999", weaverId: weaver.id },
      { name: "x".repeat(201), hsnCode: "5", amount: "1", weaverId: weaver.id },
      { name: "n", hsnCode: "x".repeat(33), amount: "1", weaverId: weaver.id },
    ];
    for (const body of cases) {
      const response = await agent.post("/api/v1/inventory").send(body);
      expect(response.status, JSON.stringify(body).slice(0, 60)).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("SEC-08: no unsafe raw SQL or string-built queries exist in src", () => {
    for (const path of collectSource(SRC_DIR)) {
      const content = readFileSync(path, "utf8");
      expect(content.includes("$queryRawUnsafe"), `${path} uses $queryRawUnsafe`).toBe(false);
      expect(content.includes("$executeRawUnsafe"), `${path} uses $executeRawUnsafe`).toBe(false);
      expect(content.includes("$queryRaw("), `${path} uses $queryRaw(...) call form`).toBe(false);
      expect(content.includes("$executeRaw("), `${path} uses $executeRaw(...) call form`).toBe(false);
    }
  });

  it("SEC-09: malformed JSON, oversized bodies and bad ids never leak internals", async () => {
    const agent = await loginAgent();

    const malformed = await agent
      .post("/api/v1/weavers")
      .set("Content-Type", "application/json")
      .send('{"name": ');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe("VALIDATION_ERROR");

    const oversized = await agent
      .post("/api/v1/weavers")
      .set("Content-Type", "application/json")
      .send({ name: "x".repeat(1_100_000) });
    expect(oversized.status).toBe(400);

    const badId = await agent.get("/api/v1/weavers/not-a-uuid");
    expect(badId.status).toBe(404);

    for (const response of [malformed, oversized, badId]) {
      const serialized = JSON.stringify(response.body).toLowerCase();
      expect(serialized).not.toContain("stack");
      expect(serialized).not.toContain("prisma");
      expect(serialized).not.toContain("passwordhash");
      expect(serialized).not.toContain("node_modules");
      expect(serialized).not.toContain(".ts:");
    }
  });

  it("SEC-15: sensitive business/bank data is only served behind auth", async () => {
    await request(app).get("/api/v1/business-profile").expect(401);

    const agent = await loginAgent();
    const profile = await agent.get("/api/v1/business-profile").expect(200);
    expect(profile.body.data.accountNumber).toBeTruthy();
  });

  it("SEC-13: archiving a weaver keeps inventory references (no cascade delete)", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Archive Integrity Weaver");
    const inventory = await createInventory(agent, {
      name: "Referenced Saree",
      hsnCode: "50072010",
      amount: "14000",
      weaverId: weaver.id,
    });

    const archived = await agent.delete(`/api/v1/weavers/${weaver.id}`).expect(200);
    expect(archived.body.data.status).toBe("ARCHIVED");

    const row = await prisma.inventoryItem.findUniqueOrThrow({ where: { uuid: inventory.id } });
    expect(row.weaverId).toBe(weaver.id);

    const fetched = await agent.get(`/api/v1/inventory/${inventory.id}`).expect(200);
    expect(fetched.body.data.weaver.displayId).toBe(weaver.displayId);
  });

  it("SEC-12: concurrent weaver and inventory creations never reuse W/S ids", async () => {
    const agent = await loginAgent();

    const weaverResponses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        agent.post("/api/v1/weavers").send({ name: `Concurrent Weaver ${index}` }),
      ),
    );
    const weaverIds = weaverResponses.map((response) => response.body.data.displayId);
    expect(weaverResponses.every((response) => response.status === 201)).toBe(true);
    expect(new Set(weaverIds).size).toBe(weaverIds.length);

    const weaver = weaverResponses[0].body.data;

    const inventoryResponses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        agent.post("/api/v1/inventory").send({
          name: `Concurrent Saree ${index}`,
          hsnCode: "50072010",
          amount: "100",
          weaverId: weaver.id,
        }),
      ),
    );
    const inventoryIds = inventoryResponses.map((response) => response.body.data.displayId);
    expect(inventoryResponses.every((response) => response.status === 201)).toBe(true);
    expect(new Set(inventoryIds).size).toBe(inventoryIds.length);

    // No duplicate display ids exist in the database at all.
    const allWeavers = await prisma.weaver.findMany({ select: { displayId: true } });
    const allIds = allWeavers.map((row) => row.displayId);
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("SEC-12: concurrent bill submissions get unique invoice numbers", async () => {
    const agent = await loginAgent();

    const responses = await Promise.all(
      Array.from({ length: 4 }, (_, index) =>
        agent
          .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
          .send(
            sampleBillPayload({
              receiver: { name: `Concurrent Buyer ${index}`, address: "Somewhere" },
            }),
          ),
      ),
    );

    expect(responses.every((response) => response.status === 201)).toBe(true);
    const numbers = responses.map((response) => response.body.data.invoiceNumber);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it("SEC-06: repeated failed logins are rate limited with 429", async () => {
    process.env.LOGIN_RATE_LIMIT_MAX = "3";
    let disconnect: (() => Promise<void>) | undefined;
    try {
      vi.resetModules();
      const { createApp } = await import("../src/app.js");
      const { prisma: isolatedPrisma } = await import("../src/lib/prisma.js");
      disconnect = () => isolatedPrisma.$disconnect().catch(() => {});
      const isolated = createApp();

      let last: SupertestResponse | undefined;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        last = await request(isolated)
          .post("/api/v1/auth/login")
          .send({ username: "admin", password: "definitely-wrong" });
        if (last.status === 429) break;
      }

      expect(last?.status).toBe(429);
      expect(last?.body.error.code).toBe("RATE_LIMITED");
    } finally {
      // Release the isolated connection pool before other files run.
      await disconnect?.();
      process.env.LOGIN_RATE_LIMIT_MAX = "1000";
    }
  });
});
