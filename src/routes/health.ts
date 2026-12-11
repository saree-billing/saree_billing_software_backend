import type { Request, Response } from "express";
import { prisma } from "../lib/prisma.js";

export async function healthHandler(_req: Request, res: Response): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ data: { status: "ok", db: "up" } });
  } catch {
    res.status(503).json({ data: { status: "degraded", db: "down" } });
  }
}
