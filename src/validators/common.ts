import { z } from "zod";
import { Decimal, type DecimalValue } from "../lib/money.js";

type DecimalOptions = {
  min?: DecimalValue;
  minExclusive?: boolean;
  max?: DecimalValue;
};

/**
 * Accepts a string or number from the client and normalizes it to a Decimal
 * rounded half-up to 2 dp. Rejects NaN, Infinity, empty strings and values
 * outside the requested range.
 */
export function decimalInput(label: string, options: DecimalOptions = {}) {
  return z
    .union([z.string(), z.number()])
    .superRefine((value, ctx) => {
      if (typeof value === "string" && value.trim() === "") {
        ctx.addIssue({ code: "custom", message: `${label} is required.` });
        return;
      }

      let parsed: DecimalValue;
      try {
        parsed = new Decimal(value);
      } catch {
        ctx.addIssue({ code: "custom", message: `${label} must be a valid number.` });
        return;
      }

      if (!parsed.isFinite()) {
        ctx.addIssue({ code: "custom", message: `${label} must be a valid number.` });
        return;
      }

      if (options.min) {
        const tooSmall = options.minExclusive ? parsed.lte(options.min) : parsed.lt(options.min);
        if (tooSmall) {
          ctx.addIssue({
            code: "custom",
            message: options.minExclusive
              ? `${label} must be greater than ${options.min.toString()}.`
              : `${label} must be at least ${options.min.toString()}.`,
          });
          return;
        }
      }

      if (options.max && parsed.gt(options.max)) {
        ctx.addIssue({
          code: "custom",
          message: `${label} must be at most ${options.max.toString()}.`,
        });
      }
    })
    .transform((value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
}

export const invoiceDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date in YYYY-MM-DD format.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Use a valid date in YYYY-MM-DD format.");
