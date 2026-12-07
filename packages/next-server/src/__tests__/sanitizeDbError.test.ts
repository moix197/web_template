import { describe, it, expect } from "vitest";
import { sanitizeDbError } from "../api/handlers/sanitizeDbError";
import { UserFacingError } from "../api/handlers/UserFacingError";
import { PUBLIC_HTTP_ERROR_BRAND } from "../api/handlers/publicHttpError";
import { uiStrings } from "@moix197/i18n";

// ---------------------------------------------------------------------------
// Helper: call sanitizeDbError for a locale and return only the message string
// ---------------------------------------------------------------------------
function msg(error: unknown, locale: string): string {
    return sanitizeDbError(error, locale).message;
}

describe("sanitizeDbError — UserFacingError key variant", () => {
    it("returns the ES translation for errors.itemIdRequired when locale='es'", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
        expect(msg(err, "es")).toBe(uiStrings.errors.itemIdRequired.es);
    });

    it("returns the EN translation for errors.itemIdRequired when locale='en'", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
        expect(msg(err, "en")).toBe(uiStrings.errors.itemIdRequired.en);
    });

    it("round-trip: key variant → ES message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
        const result = sanitizeDbError(err, "es");
        expect(result.message).toBe(uiStrings.errors.itemIdRequired.es);
        expect(result.statusCode).toBe(400);
        expect(result.err).toBe(true);
    });

    it("round-trip: key variant → EN message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
        const result = sanitizeDbError(err, "en");
        expect(result.message).toBe(uiStrings.errors.itemIdRequired.en);
    });

    it("translates errors.unexpectedError in ES", () => {
        const err = new UserFacingError({ key: "errors.unexpectedError", statusCode: 500 });
        expect(msg(err, "es")).toBe(uiStrings.errors.unexpectedError.es);
    });
});

describe("sanitizeDbError — Phase 3 representative round-trip (errors.notAssignedToItem)", () => {
    it("round-trip: errors.notAssignedToItem → ES message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.notAssignedToItem", statusCode: 403 });
        const result = sanitizeDbError(err, "es");
        expect(result.message).toBe(uiStrings.errors.notAssignedToItem.es);
        expect(result.statusCode).toBe(403);
        expect(result.err).toBe(true);
    });

    it("round-trip: errors.notAssignedToItem → EN message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.notAssignedToItem", statusCode: 403 });
        const result = sanitizeDbError(err, "en");
        expect(result.message).toBe(uiStrings.errors.notAssignedToItem.en);
    });

    it("spot-check: errors.tenantNotFound ES", () => {
        const err = new UserFacingError({ key: "errors.tenantNotFound", statusCode: 404 });
        expect(sanitizeDbError(err, "es").message).toBe(uiStrings.errors.tenantNotFound.es);
    });

    it("spot-check: errors.alreadyWorkspaceMember ES", () => {
        const err = new UserFacingError({ key: "errors.alreadyWorkspaceMember", statusCode: 409 });
        expect(sanitizeDbError(err, "es").message).toBe(uiStrings.errors.alreadyWorkspaceMember.es);
    });

    it("spot-check: errors.confirmationRequired ES", () => {
        const err = new UserFacingError({ key: "errors.confirmationRequired", statusCode: 400 });
        expect(sanitizeDbError(err, "es").message).toBe(uiStrings.errors.confirmationRequired.es);
    });
});

describe("sanitizeDbError — Phase 2 representative round-trip (errors.invitationExpired)", () => {
    it("round-trip: errors.invitationExpired → ES message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.invitationExpired", statusCode: 410 });
        const result = sanitizeDbError(err, "es");
        expect(result.message).toBe(uiStrings.errors.invitationExpired.es);
        expect(result.statusCode).toBe(410);
        expect(result.err).toBe(true);
    });

    it("round-trip: errors.invitationExpired → EN message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.invitationExpired", statusCode: 410 });
        const result = sanitizeDbError(err, "en");
        expect(result.message).toBe(uiStrings.errors.invitationExpired.en);
    });
});

describe("sanitizeDbError — Phase 5 representative round-trip (errors.fileNotFound)", () => {
    it("round-trip: errors.fileNotFound → ES message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.fileNotFound", statusCode: 404 });
        const result = sanitizeDbError(err, "es");
        expect(result.message).toBe(uiStrings.errors.fileNotFound.es);
        expect(result.statusCode).toBe(404);
        expect(result.err).toBe(true);
    });

    it("round-trip: errors.fileNotFound → EN message matches uiStrings exactly", () => {
        const err = new UserFacingError({ key: "errors.fileNotFound", statusCode: 404 });
        const result = sanitizeDbError(err, "en");
        expect(result.message).toBe(uiStrings.errors.fileNotFound.en);
    });
});

describe("sanitizeDbError — UserFacingError legacy (string) variant", () => {
    it("passes through the literal message unchanged for EN", () => {
        const err = new UserFacingError("Please provide a valid email");
        expect(msg(err, "en")).toBe("Please provide a valid email");
    });

    it("passes through the literal message unchanged for ES (not translated — legacy)", () => {
        const err = new UserFacingError("Please provide a valid email");
        expect(msg(err, "es")).toBe("Please provide a valid email");
    });

    it("preserves statusCode from legacy variant", () => {
        const err = new UserFacingError("Not found", 404);
        const result = sanitizeDbError(err, "en");
        expect(result.statusCode).toBe(404);
    });
});

describe("sanitizeDbError — DB error pattern translation", () => {
    it("returns ES duplicate message for E11000 code error", () => {
        const err = Object.assign(new Error("duplicate key error"), { code: 11000 });
        expect(msg(err, "es")).toBe(uiStrings.errors.duplicateEntry.es);
    });

    it("returns EN duplicate message for E11000 code error", () => {
        const err = Object.assign(new Error("duplicate key error"), { code: 11000 });
        expect(msg(err, "en")).toBe(uiStrings.errors.duplicateEntry.en);
    });

    it("returns ES duplicate message when E11000 appears in message text", () => {
        const err = new Error("E11000 duplicate key error collection: db.users index: email_1");
        expect(msg(err, "es")).toBe(uiStrings.errors.duplicateEntry.es);
    });

    it("returns ES validation message for ValidationError", () => {
        const err = { name: "ValidationError", message: "Validation failed", errors: {} };
        expect(msg(err, "es")).toBe(uiStrings.errors.validationError.es);
    });

    it("returns EN validation message for ValidationError", () => {
        const err = { name: "ValidationError", message: "Validation failed", errors: {} };
        expect(msg(err, "en")).toBe(uiStrings.errors.validationError.en);
    });

    it("returns ES invalid-id message for CastError", () => {
        const err = { name: "CastError", message: 'Cast to ObjectId failed for value "abc"' };
        expect(msg(err, "es")).toBe(uiStrings.errors.invalidId.es);
    });

    it("returns EN invalid-id message for CastError", () => {
        const err = { name: "CastError", message: 'Cast to ObjectId failed for value "abc"' };
        expect(msg(err, "en")).toBe(uiStrings.errors.invalidId.en);
    });

    it("returns ES connection message for ECONNREFUSED", () => {
        const err = new Error("connect ECONNREFUSED 127.0.0.1:27017");
        expect(msg(err, "es")).toBe(uiStrings.errors.connectionError.es);
    });

    it("returns EN connection message for ETIMEDOUT", () => {
        const err = new Error("connection timed out ETIMEDOUT");
        expect(msg(err, "en")).toBe(uiStrings.errors.connectionError.en);
    });

    it("returns ES connection message for topology error", () => {
        const err = new Error("topology was destroyed");
        expect(msg(err, "es")).toBe(uiStrings.errors.connectionError.es);
    });
});

describe("sanitizeDbError — fallback / unknown errors", () => {
    it("returns ES unexpected-error message for plain Error", () => {
        const err = new Error("secret internal detail");
        expect(msg(err, "es")).toBe(uiStrings.errors.unexpectedError.es);
    });

    it("returns EN unexpected-error message for plain Error", () => {
        const err = new Error("secret internal detail");
        expect(msg(err, "en")).toBe(uiStrings.errors.unexpectedError.en);
    });

    it("returns ES unexpected-error message for null", () => {
        expect(msg(null, "es")).toBe(uiStrings.errors.unexpectedError.es);
    });

    it("returns EN unexpected-error message for undefined", () => {
        expect(msg(undefined, "en")).toBe(uiStrings.errors.unexpectedError.en);
    });

    it("returns EN unexpected-error message for numeric error value", () => {
        expect(msg(42, "en")).toBe(uiStrings.errors.unexpectedError.en);
    });
});

describe("sanitizeDbError — public HTTP error (expose)", () => {
    it("translates translationKey and keeps status and code", () => {
        const err = Object.assign(new Error("You need to be logged in"), {
            [PUBLIC_HTTP_ERROR_BRAND]: true as const,
            expose: true as const,
            statusCode: 401,
            code: "session_invalid",
            translationKey: "errors.sessionInvalid",
        });
        expect(sanitizeDbError(err, "es")).toEqual({
            err: true,
            message: uiStrings.errors.sessionInvalid.es,
            statusCode: 401,
            code: "session_invalid",
        });
    });
});
