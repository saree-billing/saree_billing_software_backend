import { Router } from "express";
import { getActorId } from "../middleware/auth.js";
import { notFound } from "../lib/errors.js";
import { serializeBill, serializeBillSummary, serializeBillingAccount } from "../lib/serializers.js";
import { paginationMeta, paginationSchema, searchSchema } from "../validators/pagination.js";
import { createBillSchema } from "../validators/bill.js";
import {
  createBill,
  isAccountCode,
  listBillingAccounts,
  listBills,
} from "../services/bill-service.js";

const listQuerySchema = paginationSchema.extend({
  search: searchSchema,
});

export const billingAccountsRouter = Router();

billingAccountsRouter.get("/", async (_req, res) => {
  const accounts = await listBillingAccounts();
  res.status(200).json({ data: accounts.map(serializeBillingAccount) });
});

billingAccountsRouter.get("/:accountKey/bills", async (req, res) => {
  const accountKey = req.params.accountKey ?? "";
  if (!isAccountCode(accountKey)) throw notFound("Billing account not found.");

  const query = listQuerySchema.parse(req.query);
  const { total, bills } = await listBills(accountKey, query);

  res.status(200).json({
    data: bills.map(serializeBillSummary),
    meta: paginationMeta(query.page, query.pageSize, total),
  });
});

billingAccountsRouter.post("/:accountKey/bills", async (req, res) => {
  const accountKey = req.params.accountKey ?? "";
  if (!isAccountCode(accountKey)) throw notFound("Billing account not found.");

  const input = createBillSchema.parse(req.body);
  const { bill, replay } = await createBill(accountKey, input, getActorId(req));

  res.status(replay ? 200 : 201).json({
    data: serializeBill(bill),
    meta: { idempotentReplay: replay },
  });
});
