import type {
  Bill,
  BillItem,
  BillingAccount,
  BusinessProfile,
  InventoryItem,
  Weaver,
} from "../generated/prisma/client.js";
import { formatMoney, formatQuantity } from "./money.js";

export function serializeWeaver(weaver: Weaver) {
  return {
    id: weaver.uuid,
    displayId: weaver.displayId,
    name: weaver.name,
    details: weaver.details,
    advances: weaver.advances,
    status: weaver.status,
    createdAt: weaver.rowCreatedTime.toISOString(),
    updatedAt: weaver.rowUpdatedTime.toISOString(),
  };
}

export function serializeInventoryItem(item: InventoryItem & { weaver: Weaver }) {
  return {
    id: item.uuid,
    displayId: item.displayId,
    name: item.name,
    hsnCode: item.hsnCode,
    amount: formatMoney(item.amount),
    weaver: {
      id: item.weaver.uuid,
      displayId: item.weaver.displayId,
      name: item.weaver.name,
    },
    status: item.status,
    createdAt: item.rowCreatedTime.toISOString(),
    updatedAt: item.rowUpdatedTime.toISOString(),
  };
}

type BillWithRelations = Bill & {
  items: BillItem[];
  billingAccount: BillingAccount;
};

export function serializeBill(bill: BillWithRelations) {
  const items = [...bill.items]
    .sort((a, b) => a.lineNumber - b.lineNumber)
    .map((item) => ({
      lineNumber: item.lineNumber,
      description: item.description,
      itemName: item.itemName,
      hsnCode: item.hsnCode,
      quantity: formatQuantity(item.quantity),
      rate: formatMoney(item.rate),
      amount: formatMoney(item.amount),
    }));

  return {
    id: bill.uuid,
    accountCode: bill.billingAccount.accountCode,
    templateKey: bill.billingAccount.templateKey,
    invoiceNumber: bill.invoiceNumber,
    invoiceDate: bill.invoiceDate.toISOString().slice(0, 10),
    invoiceType: bill.invoiceType,
    status: bill.status,
    receiver: {
      name: bill.receiverName,
      address: bill.receiverAddress,
      mobile: bill.receiverMobile,
      gstin: bill.receiverGstin,
      stateCode: bill.receiverStateCode,
    },
    seller: {
      businessName: bill.sellerBusinessName,
      address: bill.sellerAddress,
      mobile: bill.sellerMobile,
      officePhone: bill.sellerOfficePhone,
      gstin: bill.sellerGstin,
      logoUrl: bill.sellerLogoUrl,
      bankName: bill.sellerBankName,
      accountName: bill.sellerAccountName,
      accountNumber: bill.sellerAccountNumber,
      ifscCode: bill.sellerIfscCode,
    },
    items,
    totalQuantity: formatQuantity(bill.totalQuantity),
    subtotal: formatMoney(bill.subtotal),
    discountPercent: formatMoney(bill.discountPercent),
    discountAmount: formatMoney(bill.discountAmount),
    taxableAmount: formatMoney(bill.taxableAmount),
    cgstRate: formatMoney(bill.cgstRate),
    cgstAmount: formatMoney(bill.cgstAmount),
    sgstRate: formatMoney(bill.sgstRate),
    sgstAmount: formatMoney(bill.sgstAmount),
    igstRate: formatMoney(bill.igstRate),
    igstAmount: formatMoney(bill.igstAmount),
    totalAfterTax: formatMoney(bill.totalAfterTax),
    amountInWords: bill.amountInWords,
    createdAt: bill.rowCreatedTime.toISOString(),
  };
}

export function serializeBillSummary(
  bill: Pick<Bill, "uuid" | "invoiceNumber" | "invoiceDate" | "invoiceType" | "receiverName" | "totalAfterTax" | "rowCreatedTime">,
) {
  return {
    id: bill.uuid,
    invoiceNumber: bill.invoiceNumber,
    invoiceDate: bill.invoiceDate.toISOString().slice(0, 10),
    invoiceType: bill.invoiceType,
    receiverName: bill.receiverName,
    totalAfterTax: formatMoney(bill.totalAfterTax),
    createdAt: bill.rowCreatedTime.toISOString(),
  };
}

export function serializeBillingAccount(account: BillingAccount) {
  return {
    id: account.uuid,
    accountCode: account.accountCode,
    displayName: account.displayName,
    templateKey: account.templateKey,
    isConfigured: account.isConfigured,
    isActive: account.isActive,
  };
}

export function serializeBusinessProfile(profile: BusinessProfile) {
  return {
    businessName: profile.businessName,
    address: profile.address,
    mobile: profile.mobile,
    officePhone: profile.officePhone,
    gstin: profile.gstin,
    logoUrl: profile.logoUrl,
    bankName: profile.bankName,
    accountName: profile.accountName,
    accountNumber: profile.accountNumber,
    ifscCode: profile.ifscCode,
  };
}
