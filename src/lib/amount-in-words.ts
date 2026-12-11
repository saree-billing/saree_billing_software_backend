import { Prisma } from "../generated/prisma/client.js";
import { roundMoney, toDecimal } from "./money.js";

const ONES = [
  "",
  "ONE",
  "TWO",
  "THREE",
  "FOUR",
  "FIVE",
  "SIX",
  "SEVEN",
  "EIGHT",
  "NINE",
  "TEN",
  "ELEVEN",
  "TWELVE",
  "THIRTEEN",
  "FOURTEEN",
  "FIFTEEN",
  "SIXTEEN",
  "SEVENTEEN",
  "EIGHTEEN",
  "NINETEEN",
];

const TENS = [
  "",
  "",
  "TWENTY",
  "THIRTY",
  "FORTY",
  "FIFTY",
  "SIXTY",
  "SEVENTY",
  "EIGHTY",
  "NINETY",
];

function twoDigitWords(value: number): string {
  if (value < 20) return ONES[value] ?? "";
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${TENS[tens] ?? ""}${ones > 0 ? ` ${ONES[ones] ?? ""}` : ""}`;
}

function threeDigitWords(value: number): string {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts: string[] = [];

  if (hundreds > 0) parts.push(`${ONES[hundreds] ?? ""} HUNDRED`);
  if (rest > 0) parts.push(twoDigitWords(rest));

  return parts.join(" ");
}

function integerToIndianWords(value: number): string {
  if (value === 0) return "ZERO";

  let remaining = value;
  const parts: string[] = [];

  const crore = Math.floor(remaining / 10000000);
  remaining %= 10000000;

  const lakh = Math.floor(remaining / 100000);
  remaining %= 100000;

  const thousand = Math.floor(remaining / 1000);
  remaining %= 1000;

  if (crore > 0) parts.push(`${threeDigitWords(crore)} CRORE`);
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} LAKH`);
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} THOUSAND`);
  if (remaining > 0) parts.push(threeDigitWords(remaining));

  return parts.join(" ");
}

/**
 * Indian-numbering amount in words, uppercase, always ending with RUPEES ONLY.
 * Example: 140805.00 -> "ONE LAKH FORTY THOUSAND EIGHT HUNDRED FIVE RUPEES ONLY"
 * With paise: 100.50 -> "ONE HUNDRED RUPEES AND FIFTY PAISE ONLY"
 */
export function amountInWords(amount: Prisma.Decimal | string | number): string {
  const normalized = roundMoney(toDecimal(amount));
  const negative = normalized.isNegative();
  const absolute = negative ? normalized.negated() : normalized;
  const [rupeePart = "0", paisePart = "00"] = absolute.toFixed(2).split(".");

  const rupees = Number(rupeePart);
  const paise = Number(paisePart);

  const rupeeWords = `${integerToIndianWords(rupees)} RUPEES`;
  const words =
    paise > 0 ? `${rupeeWords} AND ${twoDigitWords(paise)} PAISE ONLY` : `${rupeeWords} ONLY`;

  return negative ? `MINUS ${words}` : words;
}
