import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`[api] Listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

// Node terminates the process on an unhandled rejection by default, which took the API
// down whenever a Prisma transaction timed out under load. Log and keep serving instead.
process.on("unhandledRejection", (reason) => {
  console.error(
    "[api] Unhandled promise rejection (process kept alive):",
    reason instanceof Error ? reason.message : reason,
  );
});

process.on("uncaughtException", (error) => {
  console.error(
    "[api] Uncaught exception (process kept alive):",
    error instanceof Error ? error.message : error,
  );
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`[api] ${signal} received, shutting down.`);

  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();

  server.close(async () => {
    await prisma.$disconnect();
    clearTimeout(forceExit);
    process.exit(0);
  });
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
