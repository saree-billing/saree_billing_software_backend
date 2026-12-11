import { Router } from "express";
import { getActorId } from "../middleware/auth.js";
import { isUuid } from "../lib/ids.js";
import { notFound } from "../lib/errors.js";
import { serializeInventoryItem } from "../lib/serializers.js";
import { paginationMeta, paginationSchema, searchSchema, statusFilterSchema } from "../validators/pagination.js";
import { createInventorySchema } from "../validators/inventory.js";
import {
  createInventoryItem,
  getInventoryById,
  listInventory,
} from "../services/inventory-service.js";

const listQuerySchema = paginationSchema.extend({
  status: statusFilterSchema,
  search: searchSchema,
});

export const inventoryRouter = Router();

inventoryRouter.get("/", async (req, res) => {
  const query = listQuerySchema.parse(req.query);
  const { total, items } = await listInventory(query);

  res.status(200).json({
    data: items.map(serializeInventoryItem),
    meta: paginationMeta(query.page, query.pageSize, total),
  });
});

inventoryRouter.post("/", async (req, res) => {
  const input = createInventorySchema.parse(req.body);
  const item = await createInventoryItem(input, getActorId(req));

  res.status(201).json({ data: serializeInventoryItem(item) });
});

inventoryRouter.get("/:id", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Inventory item not found.");

  const item = await getInventoryById(id);
  res.status(200).json({ data: serializeInventoryItem(item) });
});
