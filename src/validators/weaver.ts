import { z } from "zod";

export const weaverNameSchema = z.string().trim().min(1, "Name is required.").max(100, "Name must be at most 100 characters.");

const details = z.record(z.string().max(50), z.string().max(2000)).superRefine((value, context) => {
  const mobile = value.mobile?.trim() ?? "";
  if (mobile && !/^\d{10}$/.test(mobile)) context.addIssue({ code: "custom", path: ["mobile"], message: "Enter a valid 10-digit Indian mobile number." });
});
const advances = z.array(z.object({ id: z.string().max(100), date: z.string().max(10), amount: z.string().max(32), description: z.string().max(1000) })).max(100);

export const createWeaverSchema = z.object({
  name: weaverNameSchema,
  details: details.optional(),
  advances: advances.optional(),
});
export const updateWeaverSchema = createWeaverSchema;
