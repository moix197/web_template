import { describe, it, expect } from "vitest";
import { sanitizeDbError } from "../api/handlers/sanitizeDbError";
import { UserFacingError } from "../api/handlers/UserFacingError";

describe("sanitizeDbError", () => {
  it("passes through UserFacingError message as-is", () => {
    const err = new UserFacingError("Please provide a valid email");
    expect(sanitizeDbError(err)).toBe("Please provide a valid email");
  });

  it("returns generic fallback for plain Error (not passthrough)", () => {
    const err = new Error("secret internal detail");
    expect(sanitizeDbError(err)).toBe(
      "An error occurred, please try again later"
    );
  });

  it("returns duplicate message for error with code 11000", () => {
    const err = Object.assign(new Error("duplicate key error"), {
      code: 11000,
    });
    expect(sanitizeDbError(err)).toBe(
      "A record with this value already exists"
    );
  });

  it("returns duplicate message when E11000 appears in message text", () => {
    const err = new Error(
      'E11000 duplicate key error collection: db.users index: email_1'
    );
    expect(sanitizeDbError(err)).toBe(
      "A record with this value already exists"
    );
  });

  it("returns cleaned field names for ValidationError", () => {
    const err = {
      name: "ValidationError",
      message: "Validation failed",
      errors: {
        email: { kind: "required", message: "Path `email` is required" },
        age: { kind: "min", message: "Path `age` (5) is less than minimum" },
      },
    };
    expect(sanitizeDbError(err)).toBe(
      "Validation failed: email is required, age is invalid"
    );
  });

  it("returns generic message for CastError", () => {
    const err = {
      name: "CastError",
      message: 'Cast to ObjectId failed for value "abc"',
    };
    expect(sanitizeDbError(err)).toBe("Invalid value provided");
  });

  it("returns service unavailable for connection errors", () => {
    const cases = [
      new Error("connect ECONNREFUSED 127.0.0.1:27017"),
      new Error("connection timed out ETIMEDOUT"),
      new Error("topology was destroyed"),
    ];
    for (const err of cases) {
      expect(sanitizeDbError(err)).toBe(
        "Service temporarily unavailable, please try again later"
      );
    }
  });

  it("returns fallback for nullish and unknown values", () => {
    expect(sanitizeDbError(null)).toBe(
      "An error occurred, please try again later"
    );
    expect(sanitizeDbError(undefined)).toBe(
      "An error occurred, please try again later"
    );
    expect(sanitizeDbError(42)).toBe(
      "An error occurred, please try again later"
    );
  });
});
