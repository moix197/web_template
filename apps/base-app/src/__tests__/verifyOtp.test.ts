/**
 * Unit tests for the OTP verification logic (`verifyOtpCode`).
 *
 * Verifies that:
 *   - Valid OTP matches — session token created, doc deleted
 *   - Wrong OTP increments failedOtpAttempts
 *   - 5 wrong OTPs deletes the doc
 *   - Expired token returns error without session creation
 *   - Double-use of valid OTP returns error on second use (doc deleted on first)
 *   - Second magic-link request: verify-otp picks up the newest doc
 *
 * All DB and JWT operations are injected via `VerifyOtpDeps`, keeping
 * tests fast and free of module-level mocking complexity.
 */
import { describe, it, expect, vi } from "vitest";
import { verifyOtpCode, type VerifyOtpDeps } from "../lib/verifyOtp";

// ─── Constants ──────────────────────────────────────────────────────────────

const TEST_EMAIL = "test@example.com";
const TEST_OTP = "123456";
const TEST_TOKEN = "abc123hex";
const MOCK_SESSION_TOKEN = "mock-jwt-session-token";

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeTokenDoc(overrides: Record<string, any> = {}) {
    return {
        _id: "token-doc-001",
        identifier: TEST_EMAIL,
        token: TEST_TOKEN,
        otpCode: TEST_OTP,
        failedOtpAttempts: 0,
        createdAt: new Date(),
        ...overrides,
    };
}

function makeUserDoc(overrides: Record<string, any> = {}) {
    return {
        _id: "user-id-001",
        account: TEST_EMAIL,
        role: "user",
        name: "test",
        image: "",
        ...overrides,
    };
}

function makeDeps(overrides: Partial<VerifyOtpDeps> = {}): VerifyOtpDeps {
    return {
        findVerificationToken: vi.fn().mockResolvedValue(null),
        deleteToken: vi.fn().mockResolvedValue(undefined),
        incrementFailedAttempts: vi.fn().mockResolvedValue(undefined),
        findOrCreateUser: vi.fn().mockResolvedValue(makeUserDoc()),
        encodeSession: vi.fn().mockResolvedValue(MOCK_SESSION_TOKEN),
        ...overrides,
    };
}

// ─── Test Cases ─────────────────────────────────────────────────────────────

describe("verifyOtpCode", () => {
    it("returns ok with sessionToken for a valid OTP", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result).toEqual({ ok: true, sessionToken: MOCK_SESSION_TOKEN });

        // Session JWT should have been encoded with user data
        expect(deps.encodeSession).toHaveBeenCalledOnce();
        expect(deps.encodeSession).toHaveBeenCalledWith(
            expect.objectContaining({
                id: "user-id-001",
                email: TEST_EMAIL,
            }),
        );

        // Token doc should be deleted after successful verification
        expect(deps.deleteToken).toHaveBeenCalledWith("token-doc-001");
    });

    it("increments failedOtpAttempts on wrong OTP", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(
                makeTokenDoc({ failedOtpAttempts: 0 }),
            ),
        });

        const result = await verifyOtpCode(TEST_EMAIL, "999999", deps);

        expect(result).toEqual(expect.objectContaining({
            ok: false,
            statusCode: 400,
        }));
        expect(result.ok === false && result.key).toBe("errors.otpIncorrectCode");

        // Should update the failed attempts counter
        expect(deps.incrementFailedAttempts).toHaveBeenCalledWith("token-doc-001", 1);

        // Should NOT delete the doc
        expect(deps.deleteToken).not.toHaveBeenCalled();

        // Should NOT encode a JWT
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    it("deletes the doc after 5 failed OTP attempts", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(
                makeTokenDoc({ failedOtpAttempts: 4 }), // 4 previous failures
            ),
        });

        const result = await verifyOtpCode(TEST_EMAIL, "999999", deps);

        expect(result).toEqual(expect.objectContaining({ ok: false }));
        expect(result.ok === false && result.key).toBe("errors.otpTooManyAttempts");

        // Should delete the doc (5th failure)
        expect(deps.deleteToken).toHaveBeenCalledWith("token-doc-001");

        // Should NOT increment (doc is deleted instead)
        expect(deps.incrementFailedAttempts).not.toHaveBeenCalled();

        // Should NOT encode a JWT
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    it("returns error for an expired token", async () => {
        const expiredDate = new Date(Date.now() - 25 * 60 * 60 * 1000); // 25 hours ago
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(
                makeTokenDoc({ createdAt: expiredDate }),
            ),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result).toEqual(expect.objectContaining({ ok: false }));
        expect(result.ok === false && result.key).toBe("errors.otpTokenExpired");

        // Should delete the expired doc
        expect(deps.deleteToken).toHaveBeenCalledWith("token-doc-001");

        // Should NOT encode a JWT
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    it("expires the OTP after 30 minutes by default (same TTL as the magic link)", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(
                makeTokenDoc({ createdAt: new Date(Date.now() - 31 * 60 * 1000) }),
            ),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result.ok === false && result.key).toBe("errors.otpTokenExpired");
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    it("returns error on second use of valid OTP (doc deleted on first success)", async () => {
        // First use: valid OTP, doc exists
        const findToken = vi.fn()
            .mockResolvedValueOnce(makeTokenDoc()) // first call: doc exists
            .mockResolvedValueOnce(null);           // second call: doc deleted

        const deps = makeDeps({ findVerificationToken: findToken });

        // First call — should succeed
        const first = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);
        expect(first.ok).toBe(true);

        // Second call — doc was deleted on first success
        const second = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);
        expect(second).toEqual(expect.objectContaining({ ok: false }));
        expect(second.ok === false && second.key).toBe("errors.otpNoToken");
    });

    it("returns error when email is missing", async () => {
        const deps = makeDeps();

        const result = await verifyOtpCode("", TEST_OTP, deps);

        expect(result).toEqual(expect.objectContaining({
            ok: false,
            key: "errors.emailRequired",
            statusCode: 400,
        }));
    });

    it("returns error when otpCode is missing", async () => {
        const deps = makeDeps();

        const result = await verifyOtpCode(TEST_EMAIL, "", deps);

        expect(result).toEqual(expect.objectContaining({
            ok: false,
            key: "errors.otpCodeRequired",
            statusCode: 400,
        }));
    });

    it("returns error when no verification token exists for the email", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(null),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result).toEqual(expect.objectContaining({
            ok: false,
            key: "errors.otpNoToken",
        }));
    });

    it("shows remaining attempts count in error args", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(
                makeTokenDoc({ failedOtpAttempts: 2 }),
            ),
        });

        const result = await verifyOtpCode(TEST_EMAIL, "999999", deps);

        expect(result.ok === false && result.key).toBe("errors.otpIncorrectCode");
        // failedOtpAttempts was 2, newAttempts = 3, remaining = 5 - 3 = 2
        expect(result.ok === false && (result as { ok: false; key: string; args?: Record<string, unknown>; statusCode: number }).args?.remaining).toBe(2);
    });

    it("returns error when user creation fails", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()),
            findOrCreateUser: vi.fn().mockResolvedValue(null),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result).toEqual(expect.objectContaining({
            ok: false,
            key: "errors.userCreationFailed",
            statusCode: 500,
        }));

        // Token should NOT be deleted on user creation failure
        // (the OTP is still valid, the failure is server-side)
        expect(deps.deleteToken).not.toHaveBeenCalled();
    });

    it("refuses a session for a banned user and consumes the code", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()),
            findOrCreateUser: vi.fn().mockResolvedValue(makeUserDoc({ role: "banned" })),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result).toEqual({ ok: false, key: "errors.signInNotAllowed", statusCode: 403 });
        expect(deps.encodeSession).not.toHaveBeenCalled();
        expect(deps.deleteToken).toHaveBeenCalledWith("token-doc-001");
    });
});

describe("send-magic-link OTP accumulation prevention", () => {
    it("second magic-link request: verify-otp picks up the newest doc's OTP", async () => {
        // The send-magic-link route deletes old docs before inserting.
        // This test verifies that if a new doc exists, its OTP is the
        // one that's verified (not an old one).
        const newDoc = makeTokenDoc({
            _id: "new-doc",
            otpCode: "222222",
            createdAt: new Date(),
        });

        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(newDoc),
        });

        const result = await verifyOtpCode(TEST_EMAIL, "222222", deps);

        expect(result.ok).toBe(true);
        expect(deps.deleteToken).toHaveBeenCalledWith("new-doc");
    });

    it("old OTP from previous magic-link request does not work", async () => {
        // After send-magic-link deletes old docs, only the new doc
        // exists. Using the old OTP code should fail.
        const newDoc = makeTokenDoc({
            _id: "new-doc",
            otpCode: "222222",
            createdAt: new Date(),
        });

        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(newDoc),
        });

        // Try with old OTP "123456" (the default in makeTokenDoc)
        const result = await verifyOtpCode(TEST_EMAIL, "123456", deps);

        expect(result.ok).toBe(false);
        expect(result.ok === false && result.key).toBe("errors.otpIncorrectCode");
    });
});
