import { z } from "zod";

export const weaverNameSchema = z.string().trim().min(1, "Name is required.").max(100, "Name must be at most 100 characters.");

export const createWeaverSchema = z.object({
  name: weaverNameSchema,
});

export const updateWeaverSchema = z.object({
  name: weaverNameSchema,
});
