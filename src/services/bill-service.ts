import { Prisma, type BillingAccount } from "../generated/prisma/client.js";
import { amountInWords } from "../lib/amount-in-words.js";
import { AppError, internalError, notFound, validationError } from "../lib/errors.js";
import { Decimal, type DecimalValue, exceedsMoneyLimit, roundMoney, roundQuantity } from "../lib/money.js";
import { prisma } from "../lib/prisma.js";
import { allocateSequence, type SequenceKey } from "../lib/sequences.js";
import type { CreateBillInput } from "../validators/bill.js";

export const ACCOUNT_CODES = ["ACCOUNT_1", "ACCOUNT_2"] as const;
export type AccountCode = (typeof ACCOUNT_CODES)[number];

const PROFILE_KEY = "DEFAULT";

const billInclude = {
  items: true,
  billingAccount: true,
} satisfies Prisma.BillInclude;

export type BillWithRelations = Prisma.BillGetPayload<{ include: typeof billInclude }>;

export function isAccountCode(value: string): value is AccountCode {
  return (ACCOUNT_CODES as readonly string[]).includes(value);
}

function invoiceSequenceKey(accountCode: AccountCode): SequenceKey {
  return accountCode === "ACCOUNT_1" ? "INVOICE_ACCOUNT_1" : "INVOICE_ACCOUNT_2";
}

function accountInactive(): AppError {
  return new AppError(409, "ACCOUNT_INACTIVE", "This billing account is not active.");
}

function templatePending(account: Pick<BillingAccount, "displayName">): AppError {
  return new AppError(
    409,
    "ACCOUNT_TEMPLATE_PENDING",
    `${account.displayName} template is pending configuration.`,
  );
}

async function getAccount(accountCode: AccountCode): Promise<BillingAccount> {
  const account = await prisma.billingAccount.findUnique({ where: { accountCode } });

  if (!account) {
    throw notFound("Billing account not found.");
  }

  return account;
}

function ensureMoneyFits(value: DecimalValue, field: string): void {
  if (exceedsMoneyLimit(value)) {
    throw validationError([{ field, message: "Amount is too large for a single invoice." }]);
  }
}

type ComputedItem = {
  inventoryItemId: string | null;
  lineNumber: number;
  description: string;
  itemName: string;
  hsnCode: string;
  quantity: DecimalValue;
  rate: DecimalValue;
  amount: DecimalValue;
};

function computeBill(input: CreateBillInput) {
  const items: ComputedItem[] = input.items.map((item, index) => {
    const quantity = roundQuantity(item.quantity);
    const rate = roundMoney(item.rate);
    const amount = roundMoney(quantity.times(rate));

    ensureMoneyFits(amount, `items.${index}.rate`);

    return {
      inventoryItemId: item.inventoryItemId,
      lineNumber: index + 1,
      description: item.description,
      itemName: item.itemName,
      hsnCode: item.hsnCode,
      quantity,
      rate,
      amount,
    };
  });

  const subtotal = roundMoney(items.reduce((sum, item) => sum.plus(item.amount), new Decimal(0)));
  ensureMoneyFits(subtotal, "items");

  const totalQuantity = roundQuantity(
    items.reduce((sum, item) => sum.plus(item.quantity), new Decimal(0)),
  );

  const discountAmount = roundMoney(
    subtotal.times(input.discountPercent).dividedBy(new Decimal(100)),
  );
  const taxableAmount = roundMoney(subtotal.minus(discountAmount));
  const cgstAmount = roundMoney(taxableAmount.times(input.rates.cgst).dividedBy(new Decimal(100)));
  const sgstAmount = roundMoney(taxableAmount.times(input.rates.sgst).dividedBy(new Decimal(100)));
  const igstAmount = roundMoney(taxableAmount.times(input.rates.igst).dividedBy(new Decimal(100)));
  const totalAfterTax = roundMoney(
    taxableAmount.plus(cgstAmount).plus(sgstAmount).plus(igstAmount),
  );

  ensureMoneyFits(discountAmount, "discountPercent");
  ensureMoneyFits(taxableAmount, "items");
  ensureMoneyFits(cgstAmount, "rates.cgst");
  ensureMoneyFits(sgstAmount, "rates.sgst");
  ensureMoneyFits(igstAmount, "rates.igst");
  ensureMoneyFits(totalAfterTax, "items");

  return {
    items,
    totalQuantity,
    subtotal,
    discountAmount,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalAfterTax,
    amountInWords: amountInWords(totalAfterTax),
  };
}

async function findByIdempotencyKey(idempotencyKey: string): Promise<BillWithRelations | null> {
  return prisma.bill.findUnique({
    where: { idempotencyKey },
    include: billInclude,
  });
}

function replayForAccount(
  bill: BillWithRelations,
  accountId: string,
): { bill: BillWithRelations; replay: true } {
  if (bill.billingAccountId !== accountId) {
    throw new AppError(
      409,
      "IDEMPOTENCY_KEY_CONFLICT",
      "This idempotency key was already used for another billing account.",
    );
  }

  return { bill, replay: true };
}

export async function createBill(accountCode: AccountCode, input: CreateBillInput, actorId: string) {
  const account = await getAccount(accountCode);

  if (!account.isActive) throw accountInactive();
  if (!account.isConfigured) throw templatePending(account);

  const existing = await findByIdempotencyKey(input.idempotencyKey);
  if (existing) {
    return { ...replayForAccount(existing, account.uuid), account };
  }

  const computed = computeBill(input);

  try {
    const bill = await prisma.$transaction(
      async (tx) => {
        const freshAccount = await tx.billingAccount.findUnique({ where: { uuid: account.uuid } });

        if (!freshAccount) throw notFound("Billing account not found.");
        if (!freshAccount.isActive) throw accountInactive();
        if (!freshAccount.isConfigured) throw templatePending(freshAccount);

        const profile = await tx.businessProfile.findUnique({ where: { profileKey: PROFILE_KEY } });
        if (!profile) throw internalError();

        const inventoryIds = [
          ...new Set(
            computed.items
              .map((item) => item.inventoryItemId)
              .filter((id): id is string => id !== null),
          ),
        ];

        if (inventoryIds.length > 0) {
          const found = await tx.inventoryItem.findMany({
            where: { uuid: { in: inventoryIds } },
            select: { uuid: true },
          });

          if (found.length !== inventoryIds.length) {
            throw validationError([
              { field: "items", message: "One or more inventory items were not found." },
            ]);
          }
        }

        const invoiceSequence = await allocateSequence(tx, invoiceSequenceKey(accountCode), actorId);

        return tx.bill.create({
          data: {
            billingAccountId: freshAccount.uuid,
            invoiceNumber: String(invoiceSequence),
            invoiceDate: new Date(`${input.invoiceDate}T00:00:00.000Z`),
            invoiceType: input.invoiceType,
            taxMode: input.taxMode,
            idempotencyKey: input.idempotencyKey,
            receiverName: input.receiver.name,
            receiverAddress: input.receiver.address,
            receiverMobile: input.receiver.mobile,
            receiverGstin: input.receiver.gstin,
            receiverStateCode: input.receiver.stateCode,
            sellerBusinessName: profile.businessName,
            sellerAddress: profile.address,
            sellerMobile: profile.mobile,
            sellerOfficePhone: profile.officePhone,
            sellerGstin: profile.gstin,
            sellerLogoUrl: profile.logoUrl,
            sellerBankName: profile.bankName,
            sellerAccountName: profile.accountName,
            sellerAccountNumber: profile.accountNumber,
            sellerIfscCode: profile.ifscCode,
            totalQuantity: computed.totalQuantity,
            subtotal: computed.subtotal,
            discountPercent: input.discountPercent,
            discountAmount: computed.discountAmount,
            taxableAmount: computed.taxableAmount,
            cgstRate: input.rates.cgst,
            cgstAmount: computed.cgstAmount,
            sgstRate: input.rates.sgst,
            sgstAmount: computed.sgstAmount,
            igstRate: input.rates.igst,
            igstAmount: computed.igstAmount,
            totalAfterTax: computed.totalAfterTax,
            amountInWords: computed.amountInWords,
            rowCreatedUserId: actorId,
            rowUpdatedUserId: actorId,
            items: {
              create: computed.items.map((item) => ({
                ...item,
                rowCreatedUserId: actorId,
                rowUpdatedUserId: actorId,
              })),
            },
          },
          include: billInclude,
        });
      },
      { maxWait: 15_000, timeout: 30_000 },
    );

    return { bill, replay: false as const, account };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const replay = await findByIdempotencyKey(input.idempotencyKey);
      if (replay) return { ...replayForAccount(replay, account.uuid), account };
    }

    throw error;
  }
}

export type BillListParams = {
  search: string;
  page: number;
  pageSize: number;
};

export async function listBills(accountCode: AccountCode, params: BillListParams) {
  const account = await getAccount(accountCode);

  const where: Prisma.BillWhereInput = { billingAccountId: account.uuid };

  if (params.search) {
    where.OR = [
      { invoiceNumber: { contains: params.search, mode: "insensitive" } },
      { receiverName: { contains: params.search, mode: "insensitive" } },
    ];
  }

  const [total, bills] = await Promise.all([
    prisma.bill.count({ where }),
    prisma.bill.findMany({
      where,
      select: {
        uuid: true,
        invoiceNumber: true,
        invoiceDate: true,
        invoiceType: true,
        receiverName: true,
        totalAfterTax: true,
        rowCreatedTime: true,
      },
      orderBy: [{ rowCreatedTime: "desc" }, { uuid: "desc" }],
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
  ]);

  return { account, total, bills };
}

export async function getBillById(id: string): Promise<BillWithRelations> {
  const bill = await prisma.bill.findUnique({
    where: { uuid: id },
    include: billInclude,
  });

  if (!bill) {
    throw notFound("Bill not found.");
  }

  return bill;
}

export async function listBillingAccounts(): Promise<BillingAccount[]> {
  return prisma.billingAccount.findMany({ orderBy: { accountCode: "asc" } });
}

export async function getBusinessProfile() {
  const profile = await prisma.businessProfile.findUnique({ where: { profileKey: PROFILE_KEY } });

  if (!profile) {
    throw notFound("Business profile is not configured.");
  }

  return profile;
}
