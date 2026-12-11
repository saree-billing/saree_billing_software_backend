import { randomUUID } from "node:crypto";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { BUSINESS_PROFILE, seedDatabase } from "../src/seed.js";

export const app = createApp();

export type TestAgent = ReturnType<typeof request.agent>;

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MONEY_PATTERN = /^-?\d+\.\d{2}$/;

export async function loginAgent() {
  return withRetry(async () => {
    const agent = request.agent(app);
    await agent
      .post("/api/v1/auth/login")
      .send({ username: "admin", password: "admin" })
      .expect(200);
    return agent;
  }, 3);
}

/** Creates an active weaver and returns the API object. */
export async function createWeaver(agent: TestAgent, name: string) {
  const response = await agent.post("/api/v1/weavers").send({ name }).expect(201);
  return response.body.data as {
    id: string;
    displayId: string;
    name: string;
    status: string;
  };
}

/** Creates an inventory item for an active weaver and returns the API object. */
export async function createInventory(
  agent: TestAgent,
  input: { name: string; hsnCode: string; amount: string; weaverId: string },
) {
  const response = await agent.post("/api/v1/inventory").send(input).expect(201);
  return response.body.data as {
    id: string;
    displayId: string;
    name: string;
    hsnCode: string;
    amount: string;
    weaver: { id: string; displayId: string; name: string };
    status: string;
  };
}

/**
 * Seven sample-like lines: total quantity 9 and subtotal 134100.00, matching
 * the Account 1 reference bill used by QA_ACCEPTANCE BILL-02.
 */
export const SAMPLE_BILL_LINES = [
  { description: "2234", itemName: "Kanchipuram silk", hsnCode: "50072010", quantity: "2", rate: "14000.00" },
  { description: "2235", itemName: "Kanchipuram silk", hsnCode: "50072010", quantity: "1", rate: "22000.00" },
  { description: "2236", itemName: "Kanchipuram silk", hsnCode: "50072010", quantity: "1", rate: "18400.00" },
  { description: "2237", itemName: "Kanchipuram silk", hsnCode: "50072010", quantity: "1", rate: "16300.00" },
  { description: "2238", itemName: "Soft silk", hsnCode: "50072010", quantity: "1", rate: "12900.00" },
  { description: "2239,2220", itemName: "Soft silk", hsnCode: "50072010", quantity: "2", rate: "10500.00" },
  { description: "2240", itemName: "Cotton silk", hsnCode: "50072010", quantity: "1", rate: "15500.00" },
] as const;

export type BillPayloadOverrides = Record<string, unknown>;

export function newIdempotencyKey(): string {
  return randomUUID();
}

/** Builds a valid ACCOUNT_1 bill payload; override any top-level field. */
export function sampleBillPayload(overrides: BillPayloadOverrides = {}) {
  return {
    idempotencyKey: newIdempotencyKey(),
    invoiceDate: "2026-12-11",
    invoiceType: "Credit",
    receiver: {
      name: "Nithyakumar Sarees",
      address: "12 Sundaram Street Arni-632301",
      mobile: "9443154461",
      gstin: "33AAAPU5186F1ZN",
      stateCode: "33",
    },
    discountPercent: "0.00",
    taxMode: "INTRA",
    rates: { cgst: "2.5", sgst: "2.5", igst: "0" },
    items: SAMPLE_BILL_LINES.map((line) => ({ ...line })),
    ...overrides,
  };
}

let baseSeedDone = false;

/** The isolated schema is enforced by tests/setup.ts; read it from the test URL. */
function testSchema(): string {
  try {
    return new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") ?? "saree_test";
  } catch {
    return "saree_test";
  }
}

async function withRetry<T>(operation: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }
  }
  throw lastError;
}

/**
 * Resets transactional data between test files.
 *
 * Uses a single TRUNCATE + a counter reset + a business-profile restore rather
 * than a long Prisma transaction per table: the remote database is high-latency
 * and its connection pool is limited, so many round trips or a wrapped
 * interactive transaction intermittently time out. Base seed rows
 * (admin, billing accounts, counters) are created once and preserved. Each step
 * is retried a couple of times to ride out transient connection resets.
 */
export async function resetDatabase(): Promise<void> {
  const schema = testSchema();

  await withRetry(() =>
    prisma.$executeRawUnsafe(
      `TRUNCATE TABLE "${schema}".bill_items, "${schema}".bills, ` +
        `"${schema}".inventory_items, "${schema}".weavers CASCADE`,
    ),
  );

  await withRetry(() =>
    prisma.$executeRawUnsafe(
      `UPDATE "${schema}".sequence_counters SET "nextValue" = CASE "key" ` +
        `WHEN 'WEAVER' THEN 0 WHEN 'INVENTORY' THEN 0 ` +
        `WHEN 'INVOICE_ACCOUNT_1' THEN 1 WHEN 'INVOICE_ACCOUNT_2' THEN 1 ` +
        `ELSE "nextValue" END`,
    ),
  );

  // Restore the business profile in case a test mutated it.
  await withRetry(() =>
    prisma.businessProfile.upsert({
      where: { profileKey: BUSINESS_PROFILE.profileKey },
      update: { ...BUSINESS_PROFILE },
      create: { ...BUSINESS_PROFILE },
    }),
  );

  if (!baseSeedDone) {
    await withRetry(() => seedDatabase());
    baseSeedDone = true;
  }
}
