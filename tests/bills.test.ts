import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma.js";
import {
  createInventory,
  createWeaver,
  loginAgent,
  MONEY_PATTERN,
  newIdempotencyKey,
  resetDatabase,
  sampleBillPayload,
  UUID_PATTERN,
} from "./helpers.js";

beforeAll(async () => {
  await resetDatabase();
});

const SAMPLE_TOTAL = {
  totalQuantity: "9",
  subtotal: "134100.00",
  taxableAmount: "134100.00",
  cgstAmount: "3352.50",
  sgstAmount: "3352.50",
  igstAmount: "0.00",
  totalAfterTax: "140805.00",
  amountInWords: "ONE LAKH FORTY THOUSAND EIGHT HUNDRED FIVE RUPEES ONLY",
} as const;

async function countBills(): Promise<number> {
  return prisma.bill.count();
}

describe("BILLS — Account 1", () => {
  it("BILL-02/BILL-01: the 7-line sample bill gets the exact totals, words and invoice number 1", async () => {
    const agent = await loginAgent();
    const payload = sampleBillPayload();

    const response = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(payload)
      .expect(201);

    const bill = response.body.data;
    expect(bill.accountCode).toBe("ACCOUNT_1");
    expect(bill.templateKey).toBe("account-1");
    expect(bill.invoiceNumber).toBe("1");
    expect(bill.invoiceDate).toBe("2026-12-11");
    expect(bill.invoiceType).toBe("Credit");
    expect(bill.status).toBe("ISSUED");
    expect(bill.id).toMatch(UUID_PATTERN);

    for (const [key, expected] of Object.entries(SAMPLE_TOTAL)) {
      expect(bill[key], `bill.${key}`).toBe(expected);
    }

    expect(bill.discountPercent).toBe("0.00");
    expect(bill.discountAmount).toBe("0.00");
    expect(bill.cgstRate).toBe("2.50");
    expect(bill.sgstRate).toBe("2.50");
    expect(bill.igstRate).toBe("0.00");

    // Every money field is a 2-dp string; every line is snapshotted in order.
    for (const key of ["subtotal", "cgstAmount", "sgstAmount", "igstAmount", "totalAfterTax"]) {
      expect(bill[key], `bill.${key} format`).toMatch(MONEY_PATTERN);
    }
    expect(bill.items).toHaveLength(7);
    expect(bill.items.map((item: { lineNumber: number }) => item.lineNumber)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(bill.items[0]).toMatchObject({
      description: "2234",
      hsnCode: "50072010",
      quantity: "2",
      rate: "14000.00",
      amount: "28000.00",
    });

    // Seller snapshot comes from the business profile, not the request.
    expect(bill.seller.businessName).toBe("S P ARULBAALAJI SILK");
    expect(bill.seller.gstin).toBe("33AHYPA6467C1Z9");
  });

  it("BILL-08: replaying the same idempotencyKey returns the same bill (200) and never a second number", async () => {
    const agent = await loginAgent();
    const payload = sampleBillPayload();
    const before = await countBills();

    const first = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(payload)
      .expect(201);
    expect(first.body.meta.idempotentReplay).toBe(false);

    const replay = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(payload)
      .expect(200);

    expect(replay.body.meta.idempotentReplay).toBe(true);
    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(replay.body.data.invoiceNumber).toBe(first.body.data.invoiceNumber);

    const after = await countBills();
    expect(after - before).toBe(1);

    // Exactly one bill carries this invoice number for the account.
    const account = await prisma.billingAccount.findUniqueOrThrow({
      where: { accountCode: "ACCOUNT_1" },
    });
    const withNumber = await prisma.bill.count({
      where: { billingAccountId: account.uuid, invoiceNumber: first.body.data.invoiceNumber },
    });
    expect(withNumber).toBe(1);
  });

  it("BILL-14: ACCOUNT_2 returns 409 ACCOUNT_TEMPLATE_PENDING and consumes no number", async () => {
    const agent = await loginAgent();
    const counterBefore = await prisma.sequenceCounter.findUniqueOrThrow({
      where: { key: "INVOICE_ACCOUNT_2" },
    });
    const billsBefore = await countBills();

    const response = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_2/bills")
      .send(sampleBillPayload())
      .expect(409);

    expect(response.body.error.code).toBe("ACCOUNT_TEMPLATE_PENDING");
    expect(response.body.error.message).toContain("pending");

    const counterAfter = await prisma.sequenceCounter.findUniqueOrThrow({
      where: { key: "INVOICE_ACCOUNT_2" },
    });
    expect(counterAfter.nextValue).toBe(counterBefore.nextValue);
    expect(counterAfter.nextValue).toBe(1n);
    expect(await countBills()).toBe(billsBefore);
  });

  it("invoice numbers increment per account (1 was used; the next is 2)", async () => {
    const agent = await loginAgent();
    const account = await prisma.billingAccount.findUniqueOrThrow({
      where: { accountCode: "ACCOUNT_1" },
    });
    const existing = await prisma.bill.findMany({
      where: { billingAccountId: account.uuid },
      select: { invoiceNumber: true },
    });
    const max = Math.max(...existing.map((bill) => Number(bill.invoiceNumber)));

    const response = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload())
      .expect(201);

    expect(Number(response.body.data.invoiceNumber)).toBe(max + 1);
    // Account 2's counter is untouched and still starts at 1.
    const account2 = await prisma.sequenceCounter.findUniqueOrThrow({
      where: { key: "INVOICE_ACCOUNT_2" },
    });
    expect(account2.nextValue).toBe(1n);
  });

  it("BILL-11/BILL-12: reprint returns the stored snapshot, unchanged after inventory and profile edits", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Snapshot Weaver");
    const inventory = await createInventory(agent, {
      name: "Snapshot Saree",
      hsnCode: "50072010",
      amount: "14000",
      weaverId: weaver.id,
    });

    const payload = sampleBillPayload({
      items: [
        {
          inventoryItemId: inventory.id,
          description: "2234",
          itemName: inventory.name,
          hsnCode: inventory.hsnCode,
          quantity: "1",
          rate: inventory.amount,
        },
      ],
    });

    const created = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(payload)
      .expect(201);
    const billId = created.body.data.id;
    const originalNumber = created.body.data.invoiceNumber;
    const billsAfterCreate = await countBills();

    // Mutate the master data AFTER issue.
    await prisma.inventoryItem.update({
      where: { uuid: inventory.id },
      data: { name: "MUTATED Saree", amount: "99999.00" },
    });
    await prisma.businessProfile.update({
      where: { profileKey: "DEFAULT" },
      data: { businessName: "MUTATED BUSINESS", accountNumber: "000000000000" },
    });

    const reprint = await agent.get(`/api/v1/bills/${billId}/print-data`).expect(200);
    const bill = reprint.body.data;

    expect(bill.invoiceNumber).toBe(originalNumber);
    expect(bill.seller.businessName).toBe("S P ARULBAALAJI SILK");
    expect(bill.seller.accountNumber).toBe("512120020109881");
    expect(bill.items[0].itemName).toBe("Snapshot Saree");
    expect(bill.items[0].rate).toBe("14000.00");
    expect(bill.items[0].amount).toBe("14000.00");
    expect(bill.totalAfterTax).toBe("14700.00"); // 14000 + 350 CGST + 350 SGST
    expect(bill.templateKey).toBe("account-1");

    // Reprint allocates no number and creates no bill.
    expect(await countBills()).toBe(billsAfterCreate);

    // GET /bills/:id returns the same snapshot.
    const plain = await agent.get(`/api/v1/bills/${billId}`).expect(200);
    expect(plain.body.data.totalAfterTax).toBe(bill.totalAfterTax);
    expect(plain.body.data.seller.businessName).toBe("S P ARULBAALAJI SILK");
  });

  it("backend totals are authoritative: client-supplied totals are ignored", async () => {
    const agent = await loginAgent();
    const payload = sampleBillPayload({
      subtotal: "1.00",
      totalAfterTax: "1.00",
      amountInWords: "ONE RUPEE ONLY",
      cgstAmount: "0.01",
      items: [
        {
          description: "9999",
          itemName: "Ignores client totals",
          hsnCode: "50072010",
          quantity: "1",
          rate: "100.00",
          amount: "1.00",
        },
      ],
    });

    const response = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(payload)
      .expect(201);

    const bill = response.body.data;
    expect(bill.subtotal).toBe("100.00");
    expect(bill.items[0].amount).toBe("100.00");
    expect(bill.cgstAmount).toBe("2.50");
    expect(bill.sgstAmount).toBe("2.50");
    expect(bill.totalAfterTax).toBe("105.00");
    expect(bill.amountInWords).toBe("ONE HUNDRED FIVE RUPEES ONLY");
  });

  it("BILL-06: a 5% discount reduces the subtotal before tax and rounds half-up", async () => {
    const agent = await loginAgent();
    const response = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload({ discountPercent: "5" }))
      .expect(201);

    const bill = response.body.data;
    expect(bill.discountPercent).toBe("5.00");
    expect(bill.subtotal).toBe("134100.00");
    expect(bill.discountAmount).toBe("6705.00");
    expect(bill.taxableAmount).toBe("127395.00");
    expect(bill.cgstAmount).toBe("3184.88");
    expect(bill.sgstAmount).toBe("3184.88");
    expect(bill.totalAfterTax).toBe("133764.76");
  });

  it("BILL-07: tax modes never apply both intra and inter groups", async () => {
    const agent = await loginAgent();

    const inter = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(
        sampleBillPayload({
          taxMode: "INTER",
          rates: { cgst: "0", sgst: "0", igst: "5" },
        }),
      )
      .expect(201);
    expect(inter.body.data.cgstAmount).toBe("0.00");
    expect(inter.body.data.sgstAmount).toBe("0.00");
    expect(inter.body.data.igstAmount).toBe("6705.00");
    expect(inter.body.data.totalAfterTax).toBe("140805.00");

    const none = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(
        sampleBillPayload({
          taxMode: "NONE",
          rates: { cgst: "0", sgst: "0", igst: "0" },
        }),
      )
      .expect(201);
    expect(none.body.data.cgstAmount).toBe("0.00");
    expect(none.body.data.sgstAmount).toBe("0.00");
    expect(none.body.data.igstAmount).toBe("0.00");
    expect(none.body.data.totalAfterTax).toBe("134100.00");

    // INTRA with a non-zero IGST is rejected.
    const badIntra = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(
        sampleBillPayload({
          taxMode: "INTRA",
          rates: { cgst: "2.5", sgst: "2.5", igst: "5" },
        }),
      )
      .expect(400);
    expect(badIntra.body.error.code).toBe("VALIDATION_ERROR");

    // INTER with a non-zero CGST/SGST is rejected.
    await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(
        sampleBillPayload({
          taxMode: "INTER",
          rates: { cgst: "2.5", sgst: "2.5", igst: "5" },
        }),
      )
      .expect(400);
  });

  it("BILL-05: a rate override is stored and printed as the client-sent snapshot", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Override Weaver");
    const inventory = await createInventory(agent, {
      name: "Override Saree",
      hsnCode: "50072010",
      amount: "14000",
      weaverId: weaver.id,
    });

    const response = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(
        sampleBillPayload({
          items: [
            {
              inventoryItemId: inventory.id,
              description: "2234",
              itemName: inventory.name,
              hsnCode: inventory.hsnCode,
              quantity: "2",
              rate: "15000.00", // higher than the inventory amount
            },
          ],
        }),
      )
      .expect(201);

    expect(response.body.data.items[0].rate).toBe("15000.00");
    expect(response.body.data.items[0].amount).toBe("30000.00");
    expect(response.body.data.subtotal).toBe("30000.00");
  });

  it("BILL-04: an inventory pick keeps the user-entered printed description, not the internal id", async () => {
    const agent = await loginAgent();
    const weaver = await createWeaver(agent, "Picker Weaver");
    const inventory = await createInventory(agent, {
      name: "Picker Saree",
      hsnCode: "50072010",
      amount: "14000",
      weaverId: weaver.id,
    });

    const response = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(
        sampleBillPayload({
          items: [
            {
              inventoryItemId: inventory.id,
              description: "2237,2220",
              itemName: inventory.name,
              hsnCode: inventory.hsnCode,
              quantity: "1",
              rate: inventory.amount,
            },
          ],
        }),
      )
      .expect(201);

    const item = response.body.data.items[0];
    expect(item.description).toBe("2237,2220");
    expect(item.description).not.toBe(inventory.displayId);
    expect(item.description).not.toBe(inventory.name);
    // The internal inventory id is never exposed in the response.
    expect(item).not.toHaveProperty("inventoryItemId");
  });

  it("BILL-10/BILL-15: history is separated by account and reads newest first", async () => {
    const agent = await loginAgent();

    const account1 = await agent
      .get("/api/v1/billing-accounts/ACCOUNT_1/bills?pageSize=100")
      .expect(200);
    expect(account1.body.data.length).toBeGreaterThan(0);
    expect(account1.body.meta.total).toBe(account1.body.data.length);

    const account2 = await agent
      .get("/api/v1/billing-accounts/ACCOUNT_2/bills")
      .expect(200);
    expect(account2.body.data).toHaveLength(0);
    expect(account2.body.meta.total).toBe(0);

    // Search filters the single account's ledger.
    const target = account1.body.data[0];
    const search = await agent
      .get(`/api/v1/billing-accounts/ACCOUNT_1/bills?search=${target.invoiceNumber}`)
      .expect(200);
    expect(search.body.data[0].invoiceNumber).toBe(target.invoiceNumber);
    expect(search.body.data[0].id).toBe(target.id);
  });

  it("rejects invalid bill payloads with 400 and unknown accounts with 404", async () => {
    const agent = await loginAgent();

    const noItems = await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload({ items: [] }))
      .expect(400);
    expect(noItems.body.error.code).toBe("VALIDATION_ERROR");

    await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload({ idempotencyKey: "not-a-uuid" }))
      .expect(400);

    await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload({ invoiceDate: "11-12-2026" }))
      .expect(400);

    await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload({ items: [{ description: "", hsnCode: "5", quantity: "1", rate: "1" }] }))
      .expect(400);

    await agent
      .post("/api/v1/billing-accounts/ACCOUNT_1/bills")
      .send(sampleBillPayload({ items: [{ description: "x", hsnCode: "5", quantity: "0", rate: "1" }] }))
      .expect(400);

    await agent
      .post("/api/v1/billing-accounts/ACCOUNT_3/bills")
      .send(sampleBillPayload({ idempotencyKey: newIdempotencyKey() }))
      .expect(404);
  });
});
