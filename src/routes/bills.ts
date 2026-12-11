import { Router } from "express";
import { notFound } from "../lib/errors.js";
import { isUuid } from "../lib/ids.js";
import { serializeBill } from "../lib/serializers.js";
import { getBillById } from "../services/bill-service.js";

export const billsRouter = Router();

billsRouter.get("/:id/print-data", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Bill not found.");

  const bill = await getBillById(id);
  res.status(200).json({ data: serializeBill(bill) });
});

billsRouter.get("/:id", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Bill not found.");

  const bill = await getBillById(id);
  res.status(200).json({ data: serializeBill(bill) });
});
