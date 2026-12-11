import { execFileSync } from "node:child_process";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config({ quiet: true });

const testUrl = process.env.TEST_DATABASE_URL;

if (!testUrl) {
  console.error("[test:setup] TEST_DATABASE_URL is required.");
  process.exit(1);
}

const parsed = new URL(testUrl);
const schema = parsed.searchParams.get("schema") ?? "";

if (!schema || schema === "public") {
  console.error("[test:setup] Refusing to run: TEST_DATABASE_URL must target a non-public schema.");
  process.exit(1);
}

if (process.env.DATABASE_URL && testUrl === process.env.DATABASE_URL) {
  console.error("[test:setup] Refusing to run: TEST_DATABASE_URL equals DATABASE_URL.");
  process.exit(1);
}

const clientUrl = new URL(testUrl);
clientUrl.searchParams.delete("schema");
clientUrl.searchParams.delete("connection_limit");

const client = new pg.Client({ connectionString: clientUrl.toString() });
await client.connect();
await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema.replaceAll('"', '""')}"`);
await client.end();

const env = { ...process.env, DATABASE_URL: testUrl, NODE_ENV: "test" };
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const run = (args) => {
  execFileSync(npx, args, {
    stdio: "inherit",
    env,
    shell: process.platform === "win32",
  });
};

run(["prisma", "migrate", "deploy"]);
run(["tsx", "scripts/reset-test-db.ts"]);

console.log(`[test:setup] Schema "${schema}" is migrated and seeded.`);
