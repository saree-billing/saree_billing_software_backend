export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Array<{ field: string; message: string }>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const unauthorized = (message = "Authentication is required.") =>
  new AppError(401, "UNAUTHORIZED", message);

export const invalidCredentials = () =>
  new AppError(401, "INVALID_CREDENTIALS", "Invalid username or password.");

export const notFound = (message = "Resource not found.") =>
  new AppError(404, "NOT_FOUND", message);

export const validationError = (
  details: Array<{ field: string; message: string }>,
  message = "Please correct the highlighted fields.",
) => new AppError(400, "VALIDATION_ERROR", message, details);

export const internalError = () =>
  new AppError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
