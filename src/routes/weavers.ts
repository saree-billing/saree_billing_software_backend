import { Router } from "express";
import { getActorId } from "../middleware/auth.js";
import { isUuid } from "../lib/ids.js";
import { notFound } from "../lib/errors.js";
import { serializeWeaver } from "../lib/serializers.js";
import { paginationMeta, paginationSchema, searchSchema, statusFilterSchema } from "../validators/pagination.js";
import { createWeaverSchema, updateWeaverSchema } from "../validators/weaver.js";
import {
  archiveWeaver,
  createWeaver,
  getWeaverById,
  listWeavers,
  renameWeaver,
} from "../services/weaver-service.js";

const listQuerySchema = paginationSchema.extend({
  status: statusFilterSchema,
  search: searchSchema,
});

export const weaversRouter = Router();

weaversRouter.get("/", async (req, res) => {
  const query = listQuerySchema.parse(req.query);
  const { total, weavers } = await listWeavers(query);

  res.status(200).json({
    data: weavers.map(serializeWeaver),
    meta: paginationMeta(query.page, query.pageSize, total),
  });
});

weaversRouter.post("/", async (req, res) => {
  const input = createWeaverSchema.parse(req.body);
  const weaver = await createWeaver(input.name, getActorId(req));

  res.status(201).json({ data: serializeWeaver(weaver) });
});

weaversRouter.get("/:id", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Weaver not found.");

  const weaver = await getWeaverById(id);
  res.status(200).json({ data: serializeWeaver(weaver) });
});

weaversRouter.patch("/:id", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Weaver not found.");

  const input = updateWeaverSchema.parse(req.body);
  const weaver = await renameWeaver(id, input.name, getActorId(req));

  res.status(200).json({ data: serializeWeaver(weaver) });
});

weaversRouter.delete("/:id", async (req, res) => {
  const id = req.params.id ?? "";
  if (!isUuid(id)) throw notFound("Weaver not found.");

  const weaver = await archiveWeaver(id, getActorId(req));

  res.status(200).json({
    data: {
      id: weaver.uuid,
      displayId: weaver.displayId,
      status: weaver.status,
    },
  });
});
