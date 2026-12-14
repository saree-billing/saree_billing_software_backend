import { z } from "zod";
import { Decimal, MAX_MONEY } from "../lib/money.js";
import { decimalInput, invoiceDateSchema } from "./common.js";

const receiverSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Receiver name is required.")
    .max(200, "Receiver name must be at most 200 characters."),
  address: z
    .string()
    .trim()
    .min(1, "Receiver address is required.")
    .max(500, "Receiver address must be at most 500 characters."),
  mobile: z.string().trim().regex(/^$|^(?:\d{10}|\+91\d{10}|\+[1-9]\d{5,14})$/, "Enter a valid international mobile number with country code.").optional().default(""),
  gstin: z.string().trim().max(20, "GSTIN must be at most 20 characters.").optional().default(""),
  stateCode: z.string().trim().max(10, "State code must be at most 10 characters.").optional().default(""),
});

const itemSchema = z.object({
  inventoryItemId: z
    .string()
    .uuid("Inventory item id must be a UUID.")
    .nullish()
    .transform((value) => value ?? null),
  description: z
    .string()
    .trim()
    .min(1, "Saree number description is required.")
    .max(500, "Description must be at most 500 characters."),
  itemName: z.string().trim().max(200, "Item name must be at most 200 characters.").optional().default(""),
  hsnCode: z.string().trim().min(1, "HSN code is required.").max(32, "HSN code must be at most 32 characters."),
  quantity: decimalInput("Quantity", { min: new Decimal(0), minExclusive: true, max: MAX_MONEY }),
  rate: decimalInput("Rate", { min: new Decimal(0), max: MAX_MONEY }),
});

const ZERO_RATE = new Decimal(0);

const ratesSchema = z.object({
  cgst: decimalInput("CGST rate", { min: new Decimal(0), max: new Decimal(100) }).default(ZERO_RATE),
  sgst: decimalInput("SGST rate", { min: new Decimal(0), max: new Decimal(100) }).default(ZERO_RATE),
  igst: decimalInput("IGST rate", { min: new Decimal(0), max: new Decimal(100) }).default(ZERO_RATE),
});

export const createBillSchema = z
  .object({
    idempotencyKey: z.string().uuid("Idempotency key must be a UUID."),
    invoiceDate: invoiceDateSchema,
    invoiceType: z.string().trim().min(1, "Invoice type is required.").max(50, "Invoice type must be at most 50 characters.").optional().default("Credit"),
    receiver: receiverSchema,
    discountPercent: decimalInput("Discount percent", { min: new Decimal(0), max: new Decimal(100) }).default(new Decimal(0)),
    taxMode: z.enum(["INTRA", "INTER", "NONE"]),
    rates: ratesSchema,
    items: z
      .array(itemSchema)
      .min(1, "At least one item is required.")
      .max(200, "A bill can have at most 200 items."),
  })
  .superRefine((data, ctx) => {
    if (data.taxMode === "INTRA" && !data.rates.igst.isZero()) {
      ctx.addIssue({
        code: "custom",
        path: ["rates", "igst"],
        message: "IGST must be 0 for an intra-state bill.",
      });
    }

    if (data.taxMode === "INTER" && (!data.rates.cgst.isZero() || !data.rates.sgst.isZero())) {
      ctx.addIssue({
        code: "custom",
        path: ["rates", "cgst"],
        message: "CGST and SGST must be 0 for an inter-state bill.",
      });
    }

    if (
      data.taxMode === "NONE" &&
      (!data.rates.cgst.isZero() || !data.rates.sgst.isZero() || !data.rates.igst.isZero())
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["rates"],
        message: "All tax rates must be 0 when tax mode is NONE.",
      });
    }
  });

export type CreateBillInput = z.infer<typeof createBillSchema>;
