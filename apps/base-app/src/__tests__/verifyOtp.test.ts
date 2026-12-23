/**
 * Unit tests for the OTP verification logic (`verifyOtpCode`).
 *
 * Verifies that:
 *   - Valid OTP matches — session token created, doc deleted
 *   - Every attempt is counted atomically before comparing (cap 5)
 *   - 5 wrong OTPs exhaust only the OTP path (doc kept: magic link still
 *     valid); concurrent guesses can't pass the cap
 *   - Expired token returns error without session creation
 *   - Double-use of valid OTP returns error on second use (doc deleted on first)
 *   - Second magic-link request: verify-otp checks only the newest doc
 *   - Success revokes the email's other pending tokens (best effort)
 *   - Several legacy accounts for the email: sign-in refused
 *
 * All DB and JWT operations are injected via `VerifyOtpDeps`, keeping
 * tests fast and free of module-level mocking complexity.
 */
import { describe, it, expect, vi } from "vitest";
import { hashOtpCode } from "../lib/otpCodeHash";
import { verifyOtpCode, type VerifyOtpDeps } from "../lib/verifyOtp";

// ─── Constants ──────────────────────────────────────────────────────────────

const TEST_EMAIL = "test@example.com";
const TEST_OTP = "123456";
const SECRET = "test-secret";
const stored = (code: string) => hashOtpCode(TEST_EMAIL, code, SECRET);
const TEST_TOKEN = "abc123hex";
const MOCK_SESSION_TOKEN = "mock-jwt-session-token";

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeTokenDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: "token-doc-001",
        identifier: TEST_EMAIL,
        token: TEST_TOKEN,
        otpCode: stored(TEST_OTP),
        failedOtpAttempts: 0,
        createdAt: new Date(),
        ...overrides,
    };
}

function makeUserDoc(overrides: Record<string, unknown> = {}) {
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
        hashOtpCode: (email, code) => hashOtpCode(email, code, SECRET),
        findVerificationToken: vi.fn().mockResolvedValue(null),
        deleteToken: vi.fn().mockResolvedValue(undefined),
        deleteTokensForIdentifier: vi.fn().mockResolvedValue(undefined),
        consumeOtpAttempt: vi.fn().mockResolvedValue(1),
        findOrCreateUser: vi.fn().mockResolvedValue(makeUserDoc()),
        encodeSession: vi.fn().mockResolvedValue(MOCK_SESSION_TOKEN),
        ...overrides,
    };
}

/**
 * In-memory token with the semantics of the route's DB ops: the conditional
 * `$inc` (`failedOtpAttempts < max`) is one synchronous step, i.e. atomic.
 */
function makeAtomicTokenStore(doc: ReturnType<typeof makeTokenDoc>) {
    let current: ReturnType<typeof makeTokenDoc> | null = { ...doc };
    let granted = 0;
    const deps: Partial<VerifyOtpDeps> = {
        findVerificationToken: vi.fn(async () => (current ? { ...current } : null)),
        consumeOtpAttempt: vi.fn(async (_id: string, max: number) => {
            await Promise.resolve(); // DB round trip: concurrent calls interleave
            if (!current || current.failedOtpAttempts >= max) return null;
            current.failedOtpAttempts += 1;
            granted += 1;
            return current.failedOtpAttempts;
        }),
        deleteToken: vi.fn(async () => {
            current = null;
        }),
    };
    return { deps, attemptsGranted: () => granted, exists: () => current !== null };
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

        // Should count the attempt atomically, capped at 5
        expect(deps.consumeOtpAttempt).toHaveBeenCalledWith("token-doc-001", 5);

        // Should NOT delete the doc
        expect(deps.deleteToken).not.toHaveBeenCalled();

        // Should NOT encode a JWT
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    // Regression: the 5th wrong guess deleted the doc, which also holds the
    // magic link, so anyone knowing the address could kill the victim's login.
    it("exhausts only the OTP path after 5 failed attempts (magic link doc kept)", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(
                makeTokenDoc({ failedOtpAttempts: 4 }), // 4 previous failures
            ),
            consumeOtpAttempt: vi.fn().mockResolvedValue(5), // this is the 5th
        });

        const result = await verifyOtpCode(TEST_EMAIL, "999999", deps);

        expect(result).toEqual(expect.objectContaining({ ok: false }));
        expect(result.ok === false && result.key).toBe("errors.otpTooManyAttempts");

        // The doc (and its magic link) survives; the counter disables the OTP
        expect(deps.deleteToken).not.toHaveBeenCalled();

        // Should NOT encode a JWT
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    it("refuses even the correct code once the attempt cap is reached", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc({ failedOtpAttempts: 5 })),
            consumeOtpAttempt: vi.fn().mockResolvedValue(null),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result.ok === false && result.key).toBe("errors.otpTooManyAttempts");
        expect(deps.deleteToken).not.toHaveBeenCalled();
        expect(deps.findOrCreateUser).not.toHaveBeenCalled();
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    // Regression: the counter was read-then-$set, so parallel guesses that all
    // read the same count each got a comparison, far past the 5-attempt cap.
    it("gives concurrent guesses at most 5 comparisons per token", async () => {
        const store = makeAtomicTokenStore(makeTokenDoc());
        const deps = makeDeps(store.deps);
        const guesses = Array.from({ length: 20 }, (_, i) =>
            i === 12 ? TEST_OTP : String(900000 + i),
        );

        const results = await Promise.all(guesses.map((code) => verifyOtpCode(TEST_EMAIL, code, deps)));

        expect(store.attemptsGranted()).toBe(5);
        // The correct code arrived after the cap: no session
        expect(results.some((r) => r.ok)).toBe(false);
        expect(deps.encodeSession).not.toHaveBeenCalled();
        expect(store.exists()).toBe(true);
    });

    it("accepts mixed-case email input (same normalisation as send-magic-link)", async () => {
        const findVerificationToken = vi.fn().mockResolvedValue(makeTokenDoc());
        const deps = makeDeps({ findVerificationToken });
        const result = await verifyOtpCode("  Test@Example.COM ", TEST_OTP, deps);
        expect(result.ok).toBe(true);
        expect(findVerificationToken).toHaveBeenCalledWith(TEST_EMAIL);
    });

    // Regression: the code was stored in clear, so read access to the
    // collection was enough to sign in as anyone with a pending code.
    it.each([
        ["the stored value itself", stored(TEST_OTP)],
        ["a code stored in clear", TEST_OTP, TEST_OTP],
        ["a hash made for another address", TEST_OTP, hashOtpCode("other@example.com", TEST_OTP, SECRET)],
        ["a hash made with another secret", TEST_OTP, hashOtpCode(TEST_EMAIL, TEST_OTP, "other")],
    ])("does not accept %s", async (_label, typed, otpCode = stored(TEST_OTP)) => {
        const deps = makeDeps({ findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc({ otpCode })) });

        const result = await verifyOtpCode(TEST_EMAIL, typed, deps);

        expect(result.ok).toBe(false);
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });

    it("never matches a doc without an OTP code", async () => {
        const deps = makeDeps({ findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc({ otpCode: null })) });
        const result = await verifyOtpCode(TEST_EMAIL, "", deps);
        expect(result.ok).toBe(false);
        const withCode = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);
        expect(withCode.ok).toBe(false);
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
            consumeOtpAttempt: vi.fn().mockResolvedValue(3),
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
        // send-magic-link keeps earlier docs (a request from anyone must not
        // revoke the owner's link); findVerificationToken returns only the
        // newest (createdAt desc), so its OTP is the one verified.
        const newDoc = makeTokenDoc({
            _id: "new-doc",
            otpCode: stored("222222"),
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
        // The older doc still exists, but only the newest doc's OTP is
        // checked, so the old code fails.
        const newDoc = makeTokenDoc({
            _id: "new-doc",
            otpCode: stored("222222"),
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

describe("verifyOtpCode: other pending tokens and account resolution", () => {
    // Regression: links / codes from earlier requests stayed usable after
    // the user had signed in with one of them.
    it("revokes the email's other pending tokens after a successful sign-in", async () => {
        const deps = makeDeps({ findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()) });

        const result = await verifyOtpCode("  Test@Example.com ", TEST_OTP, deps);

        expect(result.ok).toBe(true);
        expect(deps.deleteToken).toHaveBeenCalledWith("token-doc-001");
        expect(deps.deleteTokensForIdentifier).toHaveBeenCalledWith(TEST_EMAIL);
    });

    it("does not revoke other tokens on a failed attempt", async () => {
        const deps = makeDeps({ findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()) });

        const result = await verifyOtpCode(TEST_EMAIL, "999999", deps);

        expect(result.ok).toBe(false);
        expect(deps.deleteTokensForIdentifier).not.toHaveBeenCalled();
    });

    it("still signs in when revoking the other tokens fails", async () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()),
            deleteTokensForIdentifier: vi.fn().mockRejectedValue(new Error("db down")),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result).toEqual({ ok: true, sessionToken: MOCK_SESSION_TOKEN });
        expect(errorSpy).toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it("refuses sign-in (no session) when several accounts match the email", async () => {
        const { AmbiguousAccountError } = await import("../lib/userAccountResolver");
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()),
            findOrCreateUser: vi.fn().mockRejectedValue(new AmbiguousAccountError()),
        });

        const result = await verifyOtpCode(TEST_EMAIL, TEST_OTP, deps);

        expect(result).toEqual({ ok: false, key: "errors.signInNotAllowed", statusCode: 403 });
        expect(deps.encodeSession).not.toHaveBeenCalled();
        expect(deps.deleteTokensForIdentifier).not.toHaveBeenCalled();
    });

    it("propagates other user lookup errors", async () => {
        const deps = makeDeps({
            findVerificationToken: vi.fn().mockResolvedValue(makeTokenDoc()),
            findOrCreateUser: vi.fn().mockRejectedValue(new Error("db down")),
        });

        await expect(verifyOtpCode(TEST_EMAIL, TEST_OTP, deps)).rejects.toThrow("db down");
        expect(deps.encodeSession).not.toHaveBeenCalled();
    });
});
