import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { consumeMagicLinkEmailBudget, sendVerificationEmail, deleteMany, addItemToDb } =
    vi.hoisted(() => ({
        consumeMagicLinkEmailBudget: vi.fn(async () => true),
        sendVerificationEmail: vi.fn(),
        deleteMany: vi.fn(),
        addItemToDb: vi.fn(),
    }));
const routeConfigs = vi.hoisted((): unknown[] => []);

// Unwrap the middleware chain: the route's POST becomes the bare handler.
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }, config: unknown) => {
        routeConfigs.push(config);
        return handlers.POST;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string }) {
            super(params.key);
        }
    },
}));
vi.mock("@/data/models/models", () => ({ basicModels: { verificationTokens: { deleteMany } } }));
vi.mock("@moix197/mailer", () => ({ sendVerificationEmail }));
vi.mock("@moix197/db/server", () => ({ connectToDatabase: vi.fn(), addItemToDb }));
vi.mock("@/lib/magicLinkRateLimit", () => ({ consumeMagicLinkEmailBudget }));

import { POST } from "../app/api/auth/send-magic-link/route";
import { hashMagicLinkToken } from "@moix197/auth/src/server/magicLinkToken";
import { hashOtpCode } from "@/lib/otpCodeHash";
import crypto from "crypto";

const GENERIC_RESPONSE = {
    message: "success.magicLinkSent",
    value: { email: "victim@example.com" },
};

function makeRequest(email: unknown = "victim@example.com", callbackUrl?: unknown) {
    return new Request("http://localhost/api/auth/send-magic-link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, callbackUrl }),
    });
}

const send = (email?: unknown, callbackUrl?: unknown) =>
    (POST as unknown as (req: Request) => Promise<unknown>)(
        makeRequest(email, callbackUrl),
    );

const mailedCallbackUrl = () =>
    new URL(sendVerificationEmail.mock.calls[0]![0].magicLink).searchParams.get(
        "callbackUrl",
    );

describe("POST /api/auth/send-magic-link", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        consumeMagicLinkEmailBudget.mockResolvedValue(true);
        vi.stubEnv("AUTH_SECRET", "test-secret");
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it("declares a durable per-IP route limit with a 30/min site-wide no-IP backstop", () => {
        expect(routeConfigs[0]).toEqual(
            expect.objectContaining({
                rateLimit: expect.objectContaining({
                    strategy: "fixed-window",
                    keyBy: ["ip"],
                    limit: 5,
                    durable: true,
                    noIpFallback: { siteWideLimit: 30 },
                }),
            }),
        );
    });

    it("stores only the token hash and mails the raw token", async () => {
        await expect(send()).resolves.toEqual(GENERIC_RESPONSE);

        const stored = addItemToDb.mock.calls[0]![0].data;
        const { magicLink } = sendVerificationEmail.mock.calls[0]![0];
        const rawToken = new URL(magicLink).searchParams.get("token")!;

        expect(rawToken).toMatch(/^[a-f0-9]{64}$/);
        expect(stored.token).toBe(await hashMagicLinkToken(rawToken));
        expect(stored.token).not.toBe(rawToken);
        expect(stored).toEqual(expect.objectContaining({ identifier: "victim@example.com" }));
    });

    // Regression: each accepted request deleted the email's pending tokens, so
    // anyone could invalidate the link the owner had just received.
    it("does not delete previously issued tokens when issuing a new one", async () => {
        await send();
        await send();
        expect(deleteMany).not.toHaveBeenCalled();
        expect(addItemToDb).toHaveBeenCalledTimes(2);
    });

    // Regression: the raw-case email was stored while verify-otp looked up the lowercased one.
    it("stores, mails and rate-limits the normalised email", async () => {
        await expect(send("  Victim@Example.COM ")).resolves.toEqual(GENERIC_RESPONSE);
        expect(consumeMagicLinkEmailBudget).toHaveBeenCalledWith(expect.any(Request), "victim@example.com");
        expect(addItemToDb.mock.calls[0]![0].data.identifier).toBe("victim@example.com");
        const { to, magicLink } = sendVerificationEmail.mock.calls[0]![0];
        expect(to).toBe("victim@example.com");
        expect(new URL(magicLink).searchParams.get("email")).toBe("victim@example.com");
    });

    // Regression: randomInt(100000, 999999) never produced 999999.
    it("draws the OTP from the full 6-digit range (exclusive upper bound 1000000)", async () => {
        const randomInt = vi.spyOn(crypto, "randomInt");
        await send();
        expect(randomInt).toHaveBeenCalledWith(100000, 1000000);
        expect(sendVerificationEmail.mock.calls[0]![0].otpCode).toMatch(/^[1-9]\d{5}$/);
    });

    // Regression: the mail said 24 hours whatever the real lifetime was.
    it.each([[undefined, 30], ["10", 10]])("tells the mail the real lifetime (MAGIC_LINK_TTL_MINUTES=%s)", async (raw, minutes) => {
        vi.stubEnv("MAGIC_LINK_TTL_MINUTES", raw);
        await send();
        expect(sendVerificationEmail.mock.calls[0]![0].expiresInMinutes).toBe(minutes);
    });

    // Regression: the mailed code was stored in clear.
    it("stores only a keyed hash of the code, bound to the address", async () => {
        await send();
        const { otpCode } = sendVerificationEmail.mock.calls[0]![0];
        const stored = addItemToDb.mock.calls[0]![0].data;
        expect(JSON.stringify(stored)).not.toContain(otpCode);
        expect(stored.otpCode).toBe(hashOtpCode("victim@example.com", otpCode, "test-secret"));
    });

    it("issues nothing without a session secret", async () => {
        for (const name of ["AUTH_SECRET", "NEXTAUTH_SECRET", "APP_SECRET"]) vi.stubEnv(name, "");
        vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(send()).rejects.toThrow("errors.serverConfigError");
        expect(addItemToDb).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    it("answers normally but sends nothing when the email is over its budget", async () => {
        consumeMagicLinkEmailBudget.mockResolvedValueOnce(false);

        await expect(send()).resolves.toEqual(GENERIC_RESPONSE);

        expect(sendVerificationEmail).not.toHaveBeenCalled();
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("rejects non-string and oversized emails before touching the limiter", async () => {
        await expect(send({ $ne: null })).rejects.toThrow("errors.emailRequired");
        await expect(send(`${"a".repeat(320)}@example.com`)).rejects.toThrow(
            "errors.invalidEmailFormat",
        );
        expect(consumeMagicLinkEmailBudget).not.toHaveBeenCalled();
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    // Characterization (Phase 7): the body schema must keep these answers.
    describe("malformed bodies (characterization)", () => {
        const sendRaw = (body: unknown) =>
            (POST as unknown as (req: Request) => Promise<unknown>)(
                new Request("http://localhost/api/auth/send-magic-link", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(body),
                }),
            );

        it.each([
            ["operator object", { email: { $ne: "" } }],
            ["missing email", {}],
            ["empty string", { email: "" }],
            ["number", { email: 5 }],
            ["boolean", { email: true }],
            ["null email", { email: null }],
            ["array", { email: ["victim@example.com"] }],
            ["array body", []],
            ["string body", "victim@example.com"],
            ["number body", 5],
        ])("%s → 400 errors.emailRequired, no limiter, no write", async (_label, body) => {
            const err = await sendRaw(body).catch((e: unknown) => e);
            expect(err).toEqual(expect.objectContaining({ params: { key: "errors.emailRequired" } }));
            expect(consumeMagicLinkEmailBudget).not.toHaveBeenCalled();
            expect(addItemToDb).not.toHaveBeenCalled();
            expect(sendVerificationEmail).not.toHaveBeenCalled();
        });

        // Documented deviation (Q8): a JSON null body was a 500 TypeError.
        it("null body → 400 errors.emailRequired (was a 500 TypeError), no write", async () => {
            const err = await sendRaw(null).catch((e: unknown) => e);
            expect(err).toEqual(expect.objectContaining({ params: { key: "errors.emailRequired" } }));
            expect(addItemToDb).not.toHaveBeenCalled();
        });

        it("a string that is not an email → errors.invalidEmailFormat, no write", async () => {
            await expect(sendRaw({ email: "not-an-email" })).rejects.toThrow("errors.invalidEmailFormat");
            expect(addItemToDb).not.toHaveBeenCalled();
        });

        it.each([5, { $ne: "" }, ["/x"], null])(
            "tolerates a non-string callbackUrl %j: success, no callbackUrl in the link",
            async (callbackUrl) => {
                await expect(sendRaw({ email: "victim@example.com", callbackUrl })).resolves.toEqual(
                    GENERIC_RESPONSE,
                );
                expect(mailedCallbackUrl()).toBeNull();
            },
        );
    });

    it("keeps a same-origin relative callbackUrl in the mailed link", async () => {
        await send(undefined, "/dashboard/acme?tab=1");
        expect(mailedCallbackUrl()).toBe("/dashboard/acme?tab=1");
    });

    it.each(["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)"])(
        "drops an unsafe callbackUrl %j from the mailed link (open redirect)",
        async (callbackUrl) => {
            await send(undefined, callbackUrl);
            expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
            expect(mailedCallbackUrl()).toBeNull();
        },
    );
});
