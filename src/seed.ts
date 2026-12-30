import bcrypt from "bcryptjs";
import { pathToFileURL } from "node:url";
import type { PrismaClient } from "./generated/prisma/client.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";

export const BUSINESS_PROFILE = {
  profileKey: "DEFAULT",
  businessName: "S P ARULBAALAJI SILK",
  address: "NO 6,SAMY STREET,\nKOSAPPALAYAM,ARNI TALUK,\nTHIRUVANNAMALAI DT-632301.",
  mobile: "9843754404",
  officePhone: "0417335817",
  gstin: "33AHYPA6467C1Z9",
  logoUrl: "/assets/logo-ganesha.jpeg",
  bankName: "CUB",
  accountName: "S P ARULBAALAJI SILK",
  accountNumber: "512120020109881",
  ifscCode: "CIUB0000252",
} as const;

export const BILLING_ACCOUNTS = [
  {
    accountCode: "ACCOUNT_1",
    displayName: "Account 1",
    templateKey: "account-1",
    isConfigured: true,
    isActive: true,
  },
  {
    accountCode: "ACCOUNT_2",
    displayName: "Account 2",
    templateKey: "pending",
    isConfigured: false,
    isActive: true,
  },
] as const;

export async function seedDatabase(client: PrismaClient = prisma): Promise<void> {
  const existingAdmin = await client.adminUser.findUnique({ where: { username: "admin" } });

  if (!existingAdmin) {
    await client.adminUser.create({
      data: {
        username: "admin",
        passwordHash: await bcrypt.hash("admin", env.BCRYPT_ROUNDS),
      },
    });
  }

  for (const account of BILLING_ACCOUNTS) {
    await client.billingAccount.upsert({
      where: { accountCode: account.accountCode },
      update: {},
      create: account,
    });
  }

  await client.businessProfile.upsert({
    where: { profileKey: BUSINESS_PROFILE.profileKey },
    update: {},
    create: BUSINESS_PROFILE,
  });

  await client.sequenceCounter.createMany({
    data: [
      { key: "WEAVER", nextValue: 0n },
      { key: "INVENTORY", nextValue: 0n },
      { key: "INVOICE_ACCOUNT_1", nextValue: 1n },
      { key: "INVOICE_ACCOUNT_2", nextValue: 1n },
      { key: "SALES_INVOICE_SP_ARUL_BAALAJI", nextValue: 1n },
      { key: "SALES_INVOICE_SRI_LAXMI", nextValue: 1n },
      { key: "SAREE_SI", nextValue: 1n },
      { key: "THIRD_PARTY_SI", nextValue: 1n },
      { key: "THIRD_PARTY_BILL_SP_ARUL_BAALAJI", nextValue: 1n },
      { key: "THIRD_PARTY_BILL_SRI_LAXMI", nextValue: 1n },
    ],
    skipDuplicates: true,
  });
}

async function main(): Promise<void> {
  await seedDatabase();
  console.log(
    "[seed] Ready: demo admin, 2 billing accounts, business profile, 5 sequence counters. No sample invoices were created.",
  );
}

const entryPoint = process.argv[1];

if (entryPoint && import.meta.url === pathToFileURL(entryPoint).href) {
  main()
    .catch((error: unknown) => {
      console.error("[seed] Failed:", error instanceof Error ? error.message : "unknown error");
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
