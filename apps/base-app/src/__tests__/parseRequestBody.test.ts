import { describe, it, expect, expectTypeOf } from "vitest";
import { z } from "zod";
import { UserFacingError } from "@moix197/next-server";
import { parseRequestBody } from "@/lib/parseRequestBody";

const schema = z.object({
    email: z.string().min(1),
    otpCode: z.string().min(1),
});

const toError = (issue: z.core.$ZodIssue) =>
    issue.path[0] === "otpCode"
        ? { key: "errors.otpCodeRequired", statusCode: 422 }
        : { key: "errors.emailRequired" };

function catchError(fn: () => unknown): unknown {
    try {
        fn();
    } catch (err) {
        return err;
    }
    throw new Error("expected a throw");
}

describe("parseRequestBody", () => {
    it("returns the typed output and strips unknown keys", () => {
        const out = parseRequestBody(schema, { email: "a@b.co", otpCode: "1", tenantId: "x" }, toError);
        expect(out).toEqual({ email: "a@b.co", otpCode: "1" });
        expectTypeOf(out).toEqualTypeOf<{ email: string; otpCode: string }>();
    });

    it("throws a UserFacingError with the mapped key and status", () => {
        const err = catchError(() => parseRequestBody(schema, { email: "a@b.co", otpCode: { $gt: "" } }, toError));
        expect(err).toBeInstanceOf(UserFacingError);
        expect(err).toEqual(
            expect.objectContaining({ translationKey: "errors.otpCodeRequired", statusCode: 422 }),
        );
    });

    it("maps only the first issue (schema key order) and defaults the status to 400", () => {
        const err = catchError(() => parseRequestBody(schema, { email: 5, otpCode: 5 }, toError));
        expect(err).toEqual(expect.objectContaining({ translationKey: "errors.emailRequired", statusCode: 400 }));
    });

    it("maps a non-object body through the same callback (root issue)", () => {
        for (const body of [null, [], "a@b.co", 5]) {
            const err = catchError(() => parseRequestBody(schema, body, toError));
            expect(err).toEqual(expect.objectContaining({ translationKey: "errors.emailRequired" }));
        }
    });

    it("passes args through to the error", () => {
        const err = catchError(() =>
            parseRequestBody(schema, {}, () => ({ key: "errors.x", args: { field: "email" } })),
        );
        expect(err).toEqual(expect.objectContaining({ translationKey: "errors.x", translationArgs: { field: "email" } }));
    });
});
