import type { NextFunction, Request, Response } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { ZodError } from "zod";
import { AppError } from "../lib/errors.js";

type ErrorDetail = { field: string; message: string };

function zodDetails(error: ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : "body",
    message: issue.message,
  }));
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: ErrorDetail[],
): void {
  res.status(status).json({
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
    },
  });
}

export function notFoundHandler(_req: Request, res: Response): void {
  sendError(res, 404, "NOT_FOUND", "Resource not found.");
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof AppError) {
    sendError(res, error.statusCode, error.code, error.message, error.details);
    return;
  }

  if (error instanceof ZodError) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Please correct the highlighted fields.",
      zodDetails(error),
    );
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      sendError(res, 409, "CONFLICT", "A record with the same value already exists.");
      return;
    }

    if (error.code === "P2025") {
      sendError(res, 404, "NOT_FOUND", "Resource not found.");
      return;
    }

    if (error.code === "P2003") {
      sendError(res, 409, "CONFLICT", "This record is referenced by other data.");
      return;
    }

    if (error.code === "P2023") {
      sendError(res, 400, "VALIDATION_ERROR", "Please correct the highlighted fields.");
      return;
    }
  }

  if (error instanceof SyntaxError && "body" in error) {
    sendError(res, 400, "VALIDATION_ERROR", "Request body must be valid JSON.");
    return;
  }

  if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.too.large") {
    sendError(res, 400, "VALIDATION_ERROR", "Request body is too large.");
    return;
  }

  console.error("[api] Unhandled error:", error instanceof Error ? error.message : "unknown error");
  sendError(res, 500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
}
