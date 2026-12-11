import dotenv from "dotenv";

dotenv.config({ quiet: true });

const testUrl = process.env.TEST_DATABASE_URL;

if (!testUrl) {
  throw new Error("TEST_DATABASE_URL is required to run tests.");
}

if (!testUrl.includes("schema=saree_test")) {
  throw new Error("Tests must target the isolated `saree_test` schema.");
}

process.env.DATABASE_URL = testUrl;
process.env.NODE_ENV = "test";
process.env.COOKIE_SECURE = "false";
process.env.LOGIN_RATE_LIMIT_MAX = "1000";
