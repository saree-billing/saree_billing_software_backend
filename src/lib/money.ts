import { Prisma } from "../generated/prisma/client.js";

export const Decimal = Prisma.Decimal;
export type DecimalValue = Prisma.Decimal;

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

/** Maximum value that fits Decimal(12,2). */
export const MAX_MONEY = new Decimal("9999999999.99");

export function toDecimal(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function roundQuantity(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Money as a fixed 2-decimal string, e.g. "14000.00". */
export function formatMoney(value: Prisma.Decimal | string | number): string {
  return roundMoney(toDecimal(value)).toFixed(2);
}

/** Quantity without trailing zeroes, e.g. "9", "1.5". */
export function formatQuantity(value: Prisma.Decimal | string | number): string {
  const fixed = roundQuantity(toDecimal(value)).toFixed(2);

  if (fixed.endsWith(".00")) return fixed.slice(0, -3);
  if (fixed.endsWith("0")) return fixed.slice(0, -1);
  return fixed;
}

export function exceedsMoneyLimit(value: Prisma.Decimal): boolean {
  return value.abs().gt(MAX_MONEY);
}
