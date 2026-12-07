import { UserFacingError } from "./UserFacingError";
import { isPublicHttpError } from "./publicHttpError";

// Parallel detection logic exists in sanitizeDbError.ts (maps errors → messages).
// When adding a new error type here, update sanitizeDbError.ts as well.

const CONNECTION_PATTERNS = /ECONNREFUSED|ETIMEDOUT|topology/i;

export function resolveErrorStatus(error: unknown): number {
  if (error instanceof UserFacingError) {
    return error.statusCode;
  }

  if (isPublicHttpError(error)) {
    return error.statusCode;
  }

  if (error && typeof error === "object") {
    const err = error as {
      code?: number;
      name?: string;
      message?: string;
    };

    if (err.code === 11000 || (err.message && /E11000/.test(err.message))) {
      return 409;
    }

    if (err.name === "ValidationError") {
      return 400;
    }

    if (err.name === "CastError") {
      return 400;
    }

    if (err.message && CONNECTION_PATTERNS.test(err.message)) {
      return 503;
    }
  }

  return 500;
}
