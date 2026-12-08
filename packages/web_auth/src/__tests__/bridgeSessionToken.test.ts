/**
 * PWA bridge support: the jwt callback stamps `authTime` at interactive
 * sign-in only (a refresh keeps it), and `encodeSessionToken` mints a cookie
 * value that `getAuthToken` reads back (a NEW session, never a copied one).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import type { NextAuthConfig } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { buildAuthOptions, type AuthUserRecord } from "../server/buildAuthOptions";
import { encodeSessionToken, getAuthToken } from "../server/token";

const USER_ID = "64b7f0c2a1b2c3d4e5f60720";
const SECRET = "test-auth-secret-at-least-32-characters-long";

type JwtCallback = NonNullable<NonNullable<NextAuthConfig["callbacks"]>["jwt"]>;

function makeJwtCallback(record: AuthUserRecord | null): JwtCallback {
    const options = buildAuthOptions({
        basicModels: {
            users: { findOne: vi.fn(async () => ({ role: "user" })) },
            verificationTokens: { find: vi.fn(async () => []), deleteOne: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({})) },
        },
        userAccounts: { findByEmail: vi.fn(async () => record), findOrCreateByEmail: vi.fn(async () => record) },
        env: { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
    });
    const jwt = options.callbacks?.jwt;
    if (!jwt) throw new Error("missing jwt callback");
    return jwt;
}

afterEach(() => vi.useRealTimers());

describe("jwt callback authTime", () => {
    it("is set at sign-in and kept unchanged by later refreshes", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(1_700_000_000_000);
        const jwt = makeJwtCallback({ _id: USER_ID, role: "user", account: "member@gmail.com" });

        const signedIn = await jwt({ token: {}, user: { email: "member@gmail.com" } } as Parameters<JwtCallback>[0]);
        expect(signedIn).toEqual(expect.objectContaining({ authTime: 1_700_000_000_000 }));

        vi.setSystemTime(1_700_000_000_000 + 3_600_000);
        const refreshed = await jwt({ token: signedIn } as Parameters<JwtCallback>[0]);
        expect(refreshed).toEqual(expect.objectContaining({ authTime: 1_700_000_000_000 }));
    });
});

describe("encodeSessionToken", () => {
    it.each([true, false])("mints a cookie getAuthToken can read (secure=%s)", async (secureCookie) => {
        const claims: JWT = { id: USER_ID, email: "member@gmail.com", role: "user", authTime: 123 };
        const { name, value } = await encodeSessionToken({ token: claims, secureCookie, maxAgeSeconds: 3600, secret: SECRET });

        expect(name).toBe(secureCookie ? "__Secure-authjs.session-token" : "authjs.session-token");
        const req = new Request("https://app.example/", { headers: { cookie: `${name}=${value}` } });
        const decoded = await getAuthToken({ req, secret: SECRET });
        expect(decoded).toEqual(expect.objectContaining({ id: USER_ID, role: "user", authTime: 123 }));
        expect(await getAuthToken({ req, secret: "another-secret-that-is-also-32-chars-long" })).toBeNull();
    });
});
