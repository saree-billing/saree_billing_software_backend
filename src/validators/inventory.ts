import { z } from "zod";
import { Decimal, MAX_MONEY } from "../lib/money.js";
import { decimalInput } from "./common.js";

export const createInventorySchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(200, "Name must be at most 200 characters."),
  hsnCode: z.string().trim().min(1, "HSN code is required.").max(32, "HSN code must be at most 32 characters."),
  amount: decimalInput("Amount", { min: new Decimal(0), max: MAX_MONEY }),
  weaverId: z.string().uuid("Select a valid weaver."),
});
