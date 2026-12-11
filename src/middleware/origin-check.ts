import type { NextFunction, Request, Response } from "express";
import { allowedOrigins } from "../config/env.js";
import { AppError } from "../lib/errors.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF-style guard for cookie-authenticated state changes: a browser request
 * that carries an Origin header must come from an allowed frontend origin.
 * Requests without an Origin header (curl, server-to-server) are allowed.
 */
export function originCheck(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.header("origin");

  if (!origin || allowedOrigins().includes(origin)) {
    next();
    return;
  }

  next(new AppError(403, "ORIGIN_NOT_ALLOWED", "Request origin is not allowed."));
}
