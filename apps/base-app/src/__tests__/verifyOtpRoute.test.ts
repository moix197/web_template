/**
 * POST /api/auth/verify-otp wiring: newest-token lookup, account resolution
 * through the shared resolver, and revocation of the other pending tokens.
 * DB access is mocked (in-memory token docs and users).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { tokens, deleteOne, deleteMany, getDataFromDb, incrementItemFieldInDb, userCollection } = vi.hoisted(() => {
    type TokenDoc = { _id: string; identifier: string; otpCode: string; failedOtpAttempts: number; createdAt: Date };
    const tokens: TokenDoc[] = [];
    const remove = (match: (t: TokenDoc) => boolean) => {
        for (let i = tokens.length - 1; i >= 0; i--) if (match(tokens[i]!)) tokens.splice(i, 1);
    };
    return {
        tokens,
        deleteOne: vi.fn(async ({ _id }: { _id: string }) => remove((t) => t._id === _id)),
        deleteMany: vi.fn(async ({ identifier }: { identifier: string }) => remove((t) => t.identifier === identifier)),
        getDataFromDb: vi.fn(
            async ({ data, sort, limit }: { data: { identifier: string }; sort?: { createdAt?: number }; limit?: number }) => {
                const found = tokens.filter((t) => t.identifier === data.identifier);
                if (sort?.createdAt === -1) found.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
                return found.slice(0, limit ?? found.length).map((t) => ({ ...t }));
            },
        ),
        incrementItemFieldInDb: vi.fn(async ({ filter }: { filter: { _id: string } }) => {
            const doc = tokens.find((t) => t._id === filter._id);
            if (!doc) return null;
            doc.failedOtpAttempts += 1;
            return { ...doc };
        }),
        userCollection: { current: null as null | ReturnType<typeof import("./fakeUsersCollection").makeFakeUsersCollection> },
    };
});

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => handlers.POST,
}));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));
vi.mock("@/data/models/models", () => ({ basicModels: { verificationTokens: { deleteOne, deleteMany } } }));
vi.mock("@moix197/db/server", () => ({ connectToDatabase: vi.fn(), getDataFromDb, incrementItemFieldInDb }));
vi.mock("@/lib/userAccounts", () => ({
    get userAccountDeps() {
        return userCollection.current!.deps;
    },
}));
vi.mock("next-auth/jwt", () => ({ encode: vi.fn(async ({ token }: { token: Record<string, unknown> }) => JSON.stringify(token)) }));

import { POST } from "../app/api/auth/verify-otp/route";
import { encode } from "next-auth/jwt";
import { hashOtpCode } from "../lib/otpCodeHash";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { makeFakeUsersCollection } from "./fakeUsersCollection";

const EMAIL = "bob@x.com";
const verify = (email: string, otpCode: string, origin = "http://localhost") =>
    (POST as unknown as (req: Request) => Promise<Response>)(
        new Request(`${origin}/api/auth/verify-otp`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, otpCode }),
        }),
    );

function addToken(id: string, otpCode: string, ageMs: number, identifier = EMAIL) {
    // As send-magic-link stores it, with the secret of the running test.
    const stored = hashOtpCode(identifier, otpCode, getSessionSecret() ?? "");
    tokens.push({ _id: id, identifier, otpCode: stored, failedOtpAttempts: 0, createdAt: new Date(Date.now() - ageMs) });
}

const sessionPayload = () => vi.mocked(encode).mock.calls[0]![0].token as Record<string, unknown>;

describe("POST /api/auth/verify-otp", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        tokens.length = 0;
        vi.stubEnv("AUTH_SECRET", "test-secret");
        userCollection.current = makeFakeUsersCollection([{ account: "Bob@X.com" }]);
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it("checks the newest token (createdAt desc), not an older one", async () => {
        addToken("old", "111111", 5 * 60_000);
        addToken("new", "222222", 60_000);

        await expect(verify(EMAIL, "111111")).rejects.toThrow("errors.otpIncorrectCode");
        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { identifier: EMAIL }, sort: { createdAt: -1 }, limit: 1 }),
        );

        const response = await verify(EMAIL, "222222");
        expect(response.status).toBe(200);
    });

    // Regression: the exact lookup on the normalised email missed the legacy
    // `Bob@X.com` row and created a new, empty user.
    it("signs a legacy mixed-case account in to the SAME user and revokes the other pending tokens", async () => {
        const legacyId = userCollection.current!.users[0]!._id;
        addToken("old", "111111", 5 * 60_000);
        addToken("new", "222222", 60_000);
        addToken("other", "333333", 60_000, "someone@x.com");

        const response = await verify("  Bob@X.com ", "222222");

        expect(response.status).toBe(200);
        expect(sessionPayload()).toEqual(expect.objectContaining({ id: legacyId, email: EMAIL }));
        expect(userCollection.current!.deps.createUser).not.toHaveBeenCalled();
        expect(deleteMany).toHaveBeenCalledWith({ identifier: EMAIL });
        expect(tokens.map((t) => t._id)).toEqual(["other"]);
    });

    it("refuses sign-in on a case-insensitive collision without creating a user", async () => {
        userCollection.current = makeFakeUsersCollection([{ account: "Bob@X.com" }, { account: "BOB@x.com" }]);
        addToken("new", "222222", 60_000);

        await expect(verify(EMAIL, "222222")).rejects.toThrow("errors.signInNotAllowed");
        expect(encode).not.toHaveBeenCalled();
        expect(userCollection.current.deps.createUser).not.toHaveBeenCalled();
    });

    describe("session secret (AUTH_SECRET → NEXTAUTH_SECRET → APP_SECRET)", () => {
        const V = "0123456789abcdef0123456789abcdef";
        const DERIVED_SESSION = "1dc7ea87376b6b43218861ed0195714a0a8e08434bf2356595c0630b94b8d696";

        async function issueRealCookie(env: { AUTH_SECRET?: string; NEXTAUTH_SECRET?: string; APP_SECRET?: string }) {
            vi.stubEnv("AUTH_SECRET", env.AUTH_SECRET ?? "");
            vi.stubEnv("NEXTAUTH_SECRET", env.NEXTAUTH_SECRET ?? "");
            vi.stubEnv("APP_SECRET", env.APP_SECRET ?? "");
            vi.stubEnv("NEXTAUTH_URL", "");
            vi.stubEnv("AUTH_URL", "");
            vi.stubEnv("NODE_ENV", "test");
            const actual = await vi.importActual<typeof import("next-auth/jwt")>("next-auth/jwt");
            vi.mocked(encode).mockImplementationOnce(actual.encode);
            addToken("new", "222222", 60_000);

            const response = await verify(EMAIL, "222222");
            expect(response.status).toBe(200);
            const [pair] = (response.headers.get("set-cookie") ?? "").split(";");
            const [name, value] = pair!.split("=");
            expect(name).toBe("authjs.session-token");
            return { name, value, decode: actual.decode };
        }

        it("APP_SECRET only: issues a session cookie encoded with the derived secret", async () => {
            const { name, value, decode } = await issueRealCookie({ APP_SECRET: V });
            expect(await decode({ token: value, secret: DERIVED_SESSION, salt: name! })).toEqual(
                expect.objectContaining({ email: EMAIL }),
            );
        });

        it("explicit AUTH_SECRET: the issued cookie decodes with \"a\"", async () => {
            const { name, value, decode } = await issueRealCookie({ AUTH_SECRET: "a", NEXTAUTH_SECRET: "n", APP_SECRET: V });
            expect(await decode({ token: value, secret: "a", salt: name! })).toEqual(
                expect.objectContaining({ email: EMAIL }),
            );
        });

        it("nothing set: refuses with a server config error and issues no session", async () => {
            vi.stubEnv("AUTH_SECRET", "");
            vi.stubEnv("NEXTAUTH_SECRET", "");
            vi.stubEnv("APP_SECRET", "");
            vi.spyOn(console, "error").mockImplementation(() => undefined);
            addToken("new", "222222", 60_000);

            await expect(verify(EMAIL, "222222")).rejects.toThrow("errors.serverConfigError");
            expect(encode).not.toHaveBeenCalled();
            expect(tokens).toHaveLength(1);
        });
    });

    // Regression: NODE_ENV=production alone picked the `__Secure-` name, so a
    // production build served over http (AUTH_URL=http://…) got a cookie Auth.js
    // never reads. Auth.js: secure iff (AUTH_URL ?? NEXTAUTH_URL ?? request URL) is https.
    describe("session cookie name follows Auth.js (not NODE_ENV)", () => {
        const issuedCookie = async (origin: string) => {
            addToken("new", "222222", 60_000);
            const response = await verify(EMAIL, "222222", origin);
            expect(response.status).toBe(200);
            return response.headers.get("set-cookie") ?? "";
        };
        const setUrls = (authUrl: string, nextAuthUrl = "") => {
            vi.stubEnv("NODE_ENV", "production");
            vi.stubEnv("AUTH_URL", authUrl);
            vi.stubEnv("NEXTAUTH_URL", nextAuthUrl);
        };

        it("production over http (AUTH_URL http): plain name, no Secure flag", async () => {
            setUrls("http://app.local:3000");
            const cookie = await issuedCookie("http://app.local:3000");
            expect(cookie.startsWith("authjs.session-token=")).toBe(true);
            expect(cookie).not.toMatch(/;\s*Secure/i);
        });

        it("AUTH_URL https: __Secure- name with the Secure flag (unchanged)", async () => {
            setUrls("https://app.example.com");
            const cookie = await issuedCookie("http://internal:3000");
            expect(cookie.startsWith("__Secure-authjs.session-token=")).toBe(true);
            expect(cookie).toMatch(/;\s*Secure/i);
        });

        it("no AUTH_URL/NEXTAUTH_URL: follows the request protocol, like Auth.js", async () => {
            setUrls("");
            expect((await issuedCookie("https://app.vercel.app")).startsWith("__Secure-authjs.session-token=")).toBe(true);
            vi.mocked(encode).mockClear();
            expect((await issuedCookie("http://localhost:3000")).startsWith("authjs.session-token=")).toBe(true);
        });
    });

    // Characterization (Phase 7): the body schema must keep these answers.
    describe("malformed bodies (characterization)", () => {
        const verifyRaw = (body: unknown) =>
            (POST as unknown as (req: Request) => Promise<Response>)(
                new Request("http://localhost/api/auth/verify-otp", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(body),
                }),
            );
        const EMAIL_REQUIRED = { key: "errors.emailRequired", statusCode: 400 };
        const OTP_REQUIRED = { key: "errors.otpCodeRequired", statusCode: 400 };
        const expectNoTokenAccess = () => {
            expect(getDataFromDb).not.toHaveBeenCalled();
            expect(incrementItemFieldInDb).not.toHaveBeenCalled();
            expect(deleteOne).not.toHaveBeenCalled();
            expect(deleteMany).not.toHaveBeenCalled();
            expect(encode).not.toHaveBeenCalled();
        };

        it.each([
            ["missing email", { otpCode: "123456" }, EMAIL_REQUIRED],
            ["operator email", { email: { $ne: "" }, otpCode: "123456" }, EMAIL_REQUIRED],
            ["empty email", { email: "", otpCode: "123456" }, EMAIL_REQUIRED],
            ["number email", { email: 5, otpCode: "123456" }, EMAIL_REQUIRED],
            ["email checked before otpCode", { email: "", otpCode: { $gt: "" } }, EMAIL_REQUIRED],
            ["empty body", {}, EMAIL_REQUIRED],
            ["array body", [], EMAIL_REQUIRED],
            ["string body", "a@b.co", EMAIL_REQUIRED],
            ["operator otpCode", { email: "a@b.co", otpCode: { $gt: "" } }, OTP_REQUIRED],
            ["missing otpCode", { email: "a@b.co" }, OTP_REQUIRED],
            ["empty otpCode", { email: "a@b.co", otpCode: "" }, OTP_REQUIRED],
            ["number otpCode", { email: "a@b.co", otpCode: 123456 }, OTP_REQUIRED],
        ])("%s → 400, no token lookup", async (_label, body, expected) => {
            const err = await verifyRaw(body).catch((e: unknown) => e);
            expect(err).toEqual(expect.objectContaining({ params: expect.objectContaining(expected) }));
            expectNoTokenAccess();
        });

        // Documented deviation (Q8): a JSON null body was a 500 TypeError.
        it("null body → 400 errors.emailRequired (was a 500 TypeError), no lookup", async () => {
            const err = await verifyRaw(null).catch((e: unknown) => e);
            expect(err).toEqual(expect.objectContaining({ params: expect.objectContaining(EMAIL_REQUIRED) }));
            expectNoTokenAccess();
        });

        it("a missing session secret keeps precedence over a malformed body (500)", async () => {
            vi.stubEnv("AUTH_SECRET", "");
            vi.stubEnv("NEXTAUTH_SECRET", "");
            vi.stubEnv("APP_SECRET", "");
            vi.spyOn(console, "error").mockImplementation(() => undefined);
            const err = await verifyRaw({ email: { $ne: "" } }).catch((e: unknown) => e);
            expect(err).toEqual(
                expect.objectContaining({
                    params: expect.objectContaining({ key: "errors.serverConfigError", statusCode: 500 }),
                }),
            );
            expectNoTokenAccess();
        });

        it("a whitespace-only email still reaches the lookup (normalised to \"\") → errors.otpNoToken", async () => {
            await expect(verifyRaw({ email: "   ", otpCode: "123456" })).rejects.toThrow("errors.otpNoToken");
            expect(getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ data: { identifier: "" } }));
        });
    });

    it("creates a new user with the lowercase email", async () => {
        userCollection.current = makeFakeUsersCollection();
        addToken("new", "222222", 60_000, "new@x.com");

        const response = await verify("New@X.com", "222222");

        expect(response.status).toBe(200);
        expect(userCollection.current.users).toEqual([expect.objectContaining({ account: "new@x.com" })]);
    });
});
