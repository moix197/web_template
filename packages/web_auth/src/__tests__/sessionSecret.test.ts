/**
 * Session secret continuity: every read site resolves AUTH_SECRET →
 * NEXTAUTH_SECRET → derived from APP_SECRET, so a cookie minted with an
 * explicit secret before the change still decodes everywhere, and an
 * APP_SECRET-only deployment round-trips its own cookies.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { encode, decode, type JWT } from "next-auth/jwt";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { encodeSessionToken, getAuthToken, SESSION_COOKIE_NAME } from "../server/token";
import { requireUserWithRole } from "../server/guard";
import { buildAuthOptions } from "../server/buildAuthOptions";
import { makeItemLookup, makeUser, TEST_USER_ID } from "./lookupMocks";

const V = "0123456789abcdef0123456789abcdef";
const DERIVED_SESSION = "1dc7ea87376b6b43218861ed0195714a0a8e08434bf2356595c0630b94b8d696";
const CLAIMS: JWT = { id: TEST_USER_ID, role: "owner", account: "member@example.com" };

function setEnv(env: { AUTH_SECRET?: string; NEXTAUTH_SECRET?: string; APP_SECRET?: string }) {
    vi.stubEnv("AUTH_SECRET", env.AUTH_SECRET ?? "");
    vi.stubEnv("NEXTAUTH_SECRET", env.NEXTAUTH_SECRET ?? "");
    vi.stubEnv("APP_SECRET", env.APP_SECRET ?? "");
}

/** A cookie minted the way Auth.js / OTP did before the change (explicit secret, salt = cookie name). */
async function mintCookie(secret: string): Promise<Request> {
    const value = await encode({ token: CLAIMS, secret, salt: SESSION_COOKIE_NAME, maxAge: 3600 });
    return requestWithCookie(value);
}

function requestWithCookie(value: string): Request {
    return new Request("http://localhost/api/x", { headers: { cookie: `${SESSION_COOKIE_NAME}=${value}` } });
}

/** Legacy `requireUserWithRole` route: `secret: getSessionSecret()`. */
function requireOwner(req: Request) {
    return requireUserWithRole({
        req,
        allowedSystemRoles: ["owner"],
        category: "userTenants",
        configsForCategory: {},
        models: {},
        secret: getSessionSecret(),
        checkIfItemExistsOnDb: makeItemLookup(async () => makeUser()),
    });
}

function authOptionsSecret() {
    return buildAuthOptions({
        basicModels: {
            users: { findOne: vi.fn(async () => null) },
            verificationTokens: { find: vi.fn(async () => []), deleteOne: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({})) },
        },
        userAccounts: { findByEmail: vi.fn(async () => null), findOrCreateByEmail: vi.fn(async () => null) },
        env: { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" },
    }).secret;
}

/** Proxy config reads the secret at module load. */
async function proxyConfigSecret() {
    vi.resetModules();
    const { authConfig } = await import("../server/auth.config");
    return authConfig.secret;
}

/** The cookie decodes at every session read site. */
async function expectDecodesEverywhere(req: Request) {
    // token.ts fallback (PWA bridge / any getAuthToken without secret)
    expect(await getAuthToken({ req })).toEqual(expect.objectContaining({ id: TEST_USER_ID }));
    // Legacy `requireUserWithRole` routes pass `secret: getSessionSecret()`;
    // customApiHandler routes reach the same guard with that secret
    // (authMiddleware forwards `cfg.secret`; the injected value is asserted
    // in apps/base-app customApiHandler.test.ts).
    const { userToken } = await requireOwner(req);
    expect(userToken.id).toBe(TEST_USER_ID);
}

beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("session secret continuity (explicit secrets)", () => {
    it("NEXTAUTH_SECRET=n, APP_SECRET=V: a cookie minted with n still decodes at every site", async () => {
        setEnv({ NEXTAUTH_SECRET: "n", APP_SECRET: V });
        expect(getSessionSecret()).toBe("n");
        expect(authOptionsSecret()).toBe("n");
        expect(await proxyConfigSecret()).toBe("n");
        await expectDecodesEverywhere(await mintCookie("n"));
    });

    it("AUTH_SECRET=a, APP_SECRET=V: OTP-minted and PWA-bridge cookies decode with a", async () => {
        setEnv({ AUTH_SECRET: "a", APP_SECRET: V });
        expect(getSessionSecret()).toBe("a");
        await expectDecodesEverywhere(await mintCookie("a"));

        const bridge = await encodeSessionToken({ token: CLAIMS, secureCookie: false, maxAgeSeconds: 3600 });
        expect(await decode({ token: bridge.value, secret: "a", salt: bridge.name })).toEqual(
            expect.objectContaining({ id: TEST_USER_ID }),
        );
        await expectDecodesEverywhere(requestWithCookie(bridge.value));
    });

    it("AUTH_SECRET=a, NEXTAUTH_SECRET=n: a at every site (the minting secret)", async () => {
        setEnv({ AUTH_SECRET: "a", NEXTAUTH_SECRET: "n" });
        expect(getSessionSecret()).toBe("a");
        expect(authOptionsSecret()).toBe("a");
        expect(await proxyConfigSecret()).toBe("a");
        await expectDecodesEverywhere(await mintCookie("a"));
        expect(await getAuthToken({ req: await mintCookie("n") })).toBeNull();
    });
});

describe("session secret derived from APP_SECRET", () => {
    it("empty AUTH_SECRET / NEXTAUTH_SECRET + APP_SECRET=V → the KAT", async () => {
        setEnv({ AUTH_SECRET: "", NEXTAUTH_SECRET: "", APP_SECRET: V });
        expect(getSessionSecret()).toBe(DERIVED_SESSION);
        expect(authOptionsSecret()).toBe(DERIVED_SESSION);
        expect(await proxyConfigSecret()).toBe(DERIVED_SESSION);
    });

    it("APP_SECRET only: encodeSessionToken → getAuthToken round-trips at every site", async () => {
        setEnv({ APP_SECRET: V });
        const { value, name } = await encodeSessionToken({ token: CLAIMS, secureCookie: false, maxAgeSeconds: 3600 });
        expect(await decode({ token: value, secret: DERIVED_SESSION, salt: name })).toEqual(
            expect.objectContaining({ id: TEST_USER_ID }),
        );
        await expectDecodesEverywhere(requestWithCookie(value));
    });
});

describe("no session secret (fail closed)", () => {
    it("nothing set → undefined, encodeSessionToken throws, Auth.js configs get no secret", async () => {
        setEnv({});
        expect(getSessionSecret()).toBeUndefined();
        expect(authOptionsSecret()).toBeUndefined();
        expect(await proxyConfigSecret()).toBeUndefined();
        await expect(
            encodeSessionToken({ token: CLAIMS, secureCookie: false, maxAgeSeconds: 3600 }),
        ).rejects.toThrow(/no session secret/);
    });

    it.each(["a".repeat(64), "changemechangemechangemechangeme"])("unusable APP_SECRET %s → undefined", (bad) => {
        setEnv({ APP_SECRET: bad });
        expect(getSessionSecret()).toBeUndefined();
    });
});
