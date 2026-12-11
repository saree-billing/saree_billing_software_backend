import { prisma } from "../src/lib/prisma.js";
import { seedDatabase } from "../src/seed.js";

await prisma.$transaction([
  prisma.billItem.deleteMany(),
  prisma.bill.deleteMany(),
  prisma.inventoryItem.deleteMany(),
  prisma.weaver.deleteMany(),
  prisma.adminUser.deleteMany(),
  prisma.billingAccount.deleteMany(),
  prisma.businessProfile.deleteMany(),
  prisma.sequenceCounter.deleteMany(),
]);

await seedDatabase();
await prisma.$disconnect();

console.log("[test:setup] Test schema data reset and seeded.");
