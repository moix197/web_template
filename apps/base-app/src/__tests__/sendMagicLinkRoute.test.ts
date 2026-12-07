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
    new URL(sendVerificationEmail.mock.calls[0][0].magicLink).searchParams.get(
        "callbackUrl",
    );

describe("POST /api/auth/send-magic-link", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        consumeMagicLinkEmailBudget.mockResolvedValue(true);
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("declares a durable per-IP route limit (shared across serverless instances)", () => {
        expect(routeConfigs[0]).toEqual(
            expect.objectContaining({
                rateLimit: expect.objectContaining({ strategy: "fixed-window", keyBy: ["ip"], limit: 5, durable: true }),
            }),
        );
    });

    it("stores only the token hash and mails the raw token", async () => {
        await expect(send()).resolves.toEqual(GENERIC_RESPONSE);

        const stored = addItemToDb.mock.calls[0][0].data;
        const { magicLink } = sendVerificationEmail.mock.calls[0][0];
        const rawToken = new URL(magicLink).searchParams.get("token")!;

        expect(rawToken).toMatch(/^[a-f0-9]{64}$/);
        expect(stored.token).toBe(await hashMagicLinkToken(rawToken));
        expect(stored.token).not.toBe(rawToken);
        expect(stored).toEqual(expect.objectContaining({ identifier: "victim@example.com" }));
        expect(deleteMany).toHaveBeenCalledWith({ identifier: "victim@example.com" });
    });

    it("answers normally but sends nothing when the email is over its budget", async () => {
        consumeMagicLinkEmailBudget.mockResolvedValueOnce(false);

        await expect(send()).resolves.toEqual(GENERIC_RESPONSE);

        expect(sendVerificationEmail).not.toHaveBeenCalled();
        expect(deleteMany).not.toHaveBeenCalled();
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
