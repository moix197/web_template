import { describe, it, expect } from "vitest";
import { resolveErrorStatus } from "../api/handlers/resolveErrorStatus";
import { UserFacingError } from "../api/handlers/UserFacingError";

describe("resolveErrorStatus", () => {
  it("returns 400 for UserFacingError with default statusCode", () => {
    const err = new UserFacingError("Bad input");
    expect(resolveErrorStatus(err)).toBe(400);
  });

  it("returns explicit statusCode from UserFacingError", () => {
    const err = new UserFacingError("Not found", 404);
    expect(resolveErrorStatus(err)).toBe(404);
  });

  it("returns 409 for duplicate key error via code 11000", () => {
    const err = Object.assign(new Error("duplicate key error"), {
      code: 11000,
    });
    expect(resolveErrorStatus(err)).toBe(409);
  });

  it("returns 409 when E11000 appears in message text", () => {
    const err = new Error(
      "E11000 duplicate key error collection: db.users index: email_1"
    );
    expect(resolveErrorStatus(err)).toBe(409);
  });

  it("returns 400 for ValidationError", () => {
    const err = {
      name: "ValidationError",
      message: "Validation failed",
      errors: {
        email: { kind: "required", message: "Path `email` is required" },
      },
    };
    expect(resolveErrorStatus(err)).toBe(400);
  });

  it("returns 400 for CastError", () => {
    const err = {
      name: "CastError",
      message: 'Cast to ObjectId failed for value "abc"',
    };
    expect(resolveErrorStatus(err)).toBe(400);
  });

  it("returns 503 for connection errors", () => {
    const cases = [
      new Error("connect ECONNREFUSED 127.0.0.1:27017"),
      new Error("connection timed out ETIMEDOUT"),
      new Error("topology was destroyed"),
    ];
    for (const err of cases) {
      expect(resolveErrorStatus(err)).toBe(503);
    }
  });

  it("returns 500 for plain Error", () => {
    const err = new Error("something unexpected");
    expect(resolveErrorStatus(err)).toBe(500);
  });

  it("returns 500 for null and undefined", () => {
    expect(resolveErrorStatus(null)).toBe(500);
    expect(resolveErrorStatus(undefined)).toBe(500);
  });
});
