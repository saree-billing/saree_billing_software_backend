import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

function readUrlOptions(databaseUrl: string): {
  connectionString: string;
  schema?: string;
  max: number;
} {
  const url = new URL(databaseUrl);
  const schema = url.searchParams.get("schema") ?? undefined;
  const limitParam = Number(url.searchParams.get("connection_limit") ?? "5");

  url.searchParams.delete("schema");
  url.searchParams.delete("connection_limit");

  return {
    connectionString: url.toString(),
    schema,
    max: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 5,
  };
}

export function createPrismaClient(databaseUrl: string = env.DATABASE_URL): PrismaClient {
  const { connectionString, schema, max } = readUrlOptions(databaseUrl);
  const adapter = new PrismaPg({ connectionString, max }, { schema });

  return new PrismaClient({ adapter });
}

export const prisma = createPrismaClient();
