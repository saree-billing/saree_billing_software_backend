import bcrypt from "bcryptjs";
import { env } from "../config/env.js";
import { invalidCredentials, unauthorized } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";

let dummyHashPromise: Promise<string> | undefined;

function dummyHash(): Promise<string> {
  dummyHashPromise ??= bcrypt.hash("invalid-login-placeholder", env.BCRYPT_ROUNDS);
  return dummyHashPromise;
}

export async function authenticate(username: string, password: string) {
  const user = await prisma.adminUser.findUnique({ where: { username } });
  const hash = user?.passwordHash ?? (await dummyHash());
  const passwordMatches = await bcrypt.compare(password, hash);

  if (!user || !user.isActive || !passwordMatches) {
    throw invalidCredentials();
  }

  await prisma.adminUser.update({
    where: { uuid: user.uuid },
    data: { lastLoginAt: new Date(), rowUpdatedUserId: user.uuid },
  });

  return { id: user.uuid, username: user.username };
}

export async function getActiveUser(id: string) {
  const user = await prisma.adminUser.findUnique({
    where: { uuid: id },
    select: { uuid: true, username: true, isActive: true },
  });

  if (!user || !user.isActive) {
    throw unauthorized("Your session is no longer valid.");
  }

  return { id: user.uuid, username: user.username };
}
