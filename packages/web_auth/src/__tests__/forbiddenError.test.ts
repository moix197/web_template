/**
 * Role and permission refusals answer 403 `forbidden`, never the 401
 * `session_invalid` contract that signs the client out.
 */
import { describe, it, expect } from "vitest";
import { isPublicHttpError, resolveErrorStatus, sanitizeDbError } from "@moix197/next-server";
import { isSessionInvalidResponse } from "@moix197/helpers/src/sessionInvalid";
import { ForbiddenError } from "../server/forbiddenError";
import { SessionRejectedError } from "../server/sessionUser";

const SYSTEM_REFUSAL = "You don't have the required system permissions.";

function bodyOf(error: unknown, locale = "es") {
    const { statusCode, ...body } = sanitizeDbError(error, locale);
    return { statusCode, body };
}

describe("ForbiddenError", () => {
    it("carries the real next-server public HTTP error brand", () => {
        expect(isPublicHttpError(new ForbiddenError(SYSTEM_REFUSAL))).toBe(true);
    });

    it("resolves to 403", () => {
        expect(resolveErrorStatus(new ForbiddenError(SYSTEM_REFUSAL))).toBe(403);
    });

    it("answers { err, message, code: forbidden } with the English message untranslated", () => {
        const { statusCode, body } = bodyOf(new ForbiddenError(SYSTEM_REFUSAL));
        expect(statusCode).toBe(403);
        expect(body).toEqual({ err: true, message: SYSTEM_REFUSAL, code: "forbidden" });
    });

    it("never satisfies the session-invalid sign-out contract", () => {
        const { statusCode, body } = bodyOf(new ForbiddenError(SYSTEM_REFUSAL));
        expect(isSessionInvalidResponse(statusCode, body)).toBe(false);
        // Even a forged 401 status with this body is not a session invalidation.
        expect(isSessionInvalidResponse(401, body)).toBe(false);
    });

    it("is an Error named ForbiddenError", () => {
        const error = new ForbiddenError(SYSTEM_REFUSAL);
        expect(error).toBeInstanceOf(Error);
        expect(error.name).toBe("ForbiddenError");
        expect(error.message).toBe(SYSTEM_REFUSAL);
    });
});

describe("SessionRejectedError (unchanged 401 contract)", () => {
    it("still resolves to 401 + session_invalid and signs the client out", () => {
        const error = new SessionRejectedError();
        expect(resolveErrorStatus(error)).toBe(401);
        const { statusCode, body } = bodyOf(error, "en");
        expect(statusCode).toBe(401);
        expect(body).toEqual(expect.objectContaining({ err: true, code: "session_invalid" }));
        expect(isSessionInvalidResponse(statusCode, body)).toBe(true);
    });
});
