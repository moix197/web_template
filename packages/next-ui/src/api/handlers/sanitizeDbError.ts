import { UserFacingError } from "./UserFacingError";

// Parallel detection logic exists in resolveErrorStatus.ts (maps errors → HTTP status codes).
// When adding a new error type here, update resolveErrorStatus.ts as well.

const CONNECTION_PATTERNS = /ECONNREFUSED|ETIMEDOUT|topology/i;

function cleanValidationErrors(error: { errors?: Record<string, unknown> }): string {
  const fields = Object.keys(error.errors ?? {});
  if (fields.length === 0) return "Validation failed";

  const cleaned = fields.map((field) => {
    const err = error.errors![field] as { kind?: string };
    if (err?.kind === "required") return `${field} is required`;
    return `${field} is invalid`;
  });

  return `Validation failed: ${cleaned.join(", ")}`;
}

export function sanitizeDbError(error: unknown): string {
  if (error instanceof UserFacingError) {
    return error.message;
  }

  if (error && typeof error === "object") {
    const err = error as { code?: number; name?: string; message?: string; errors?: Record<string, unknown> };

    if (err.code === 11000 || (err.message && /E11000/.test(err.message))) {
      return "A record with this value already exists";
    }

    if (err.name === "ValidationError") {
      return cleanValidationErrors(err);
    }

    if (err.name === "CastError") {
      return "Invalid value provided";
    }

    if (err.message && CONNECTION_PATTERNS.test(err.message)) {
      return "Service temporarily unavailable, please try again later";
    }
  }

  return "An error occurred, please try again later";
}
