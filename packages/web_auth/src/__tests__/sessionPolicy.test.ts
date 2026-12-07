import { describe, it, expect, vi } from "vitest";
import {
    DEFAULT_ROLE_REFRESH_SECONDS,
    DEFAULT_SESSION_MAX_AGE_SECONDS,
    refreshTokenRole,
    resolveRoleRefreshSeconds,
    resolveSessionMaxAgeSeconds,
} from "../server/sessionPolicy";
import {
    buildAuthOptions,
    type AuthModels,
    type AuthUserRecord,
    type AuthUsersModel,
    type UserAccountResolver,
} from "../server/buildAuthOptions";
import type { MagicLinkTokenModel } from "../server/magicLinkToken";
import type { NextAuthConfig } from "next-auth";
import type { JWT } from "next-auth/jwt";

const NOW = 1_700_000_000_000;
const USER_ID = "64b7f0c2a1b2c3d4e5f60720";
const REFRESH_SECONDS = 300;

function makeToken(overrides: Partial<JWT> = {}): JWT {
    return {
        id: USER_ID,
        account: "member@example.com",
        email: "member@example.com",
        role: "user",
        roleCheckedAt: NOW - REFRESH_SECONDS * 1000 - 1,
        ...overrides,
    };
}

function makeUsersModel(user: AuthUserRecord | null) {
    return { findOne: vi.fn<AuthUsersModel["findOne"]>(async () => user) };
}

function makeTokenModel(): MagicLinkTokenModel {
    return {
        find: vi.fn<MagicLinkTokenModel["find"]>(async () => []),
        deleteOne: vi.fn<MagicLinkTokenModel["deleteOne"]>(async () => ({ deletedCount: 0 })),
        deleteMany: vi.fn<MagicLinkTokenModel["deleteMany"]>(async () => ({ deletedCount: 0 })),
    };
}

function makeAuthModels(overrides: Partial<AuthModels> = {}): AuthModels {
    return { users: makeUsersModel(null), verificationTokens: makeTokenModel(), ...overrides };
}

type Callbacks = NonNullable<NextAuthConfig["callbacks"]>;

function callbackOf<K extends "jwt" | "signIn">(options: NextAuthConfig, key: K): NonNullable<Callbacks[K]> {
    const callback = options.callbacks?.[key];
    if (!callback) throw new Error(`missing ${key} callback`);
    return callback;
}

/**
 * Auth.js calls `jwt` WITHOUT `user` after sign-in (refresh path), although
 * its params type marks `user` required; this builds that runtime shape.
 */
function refreshJwtParams(token: JWT): Parameters<Callbacks["jwt"] & {}>[0] {
    return { token } as Parameters<Callbacks["jwt"] & {}>[0];
}

function makeUserAccounts(record: AuthUserRecord | null): UserAccountResolver {
    return {
        findByEmail: vi.fn<UserAccountResolver["findByEmail"]>(async () => record),
        findOrCreateByEmail: vi.fn<UserAccountResolver["findOrCreateByEmail"]>(async () => record),
    };
}

describe("session env parsing", () => {
    it("defaults to 7 days / 5 minutes", () => {
        expect(resolveSessionMaxAgeSeconds()).toBe(7 * 24 * 60 * 60);
        expect(DEFAULT_SESSION_MAX_AGE_SECONDS).toBe(604_800);
        expect(resolveRoleRefreshSeconds()).toBe(DEFAULT_ROLE_REFRESH_SECONDS);
    });

    it("accepts positive integers and ignores garbage", () => {
        expect(resolveSessionMaxAgeSeconds("3600")).toBe(3600);
        expect(resolveSessionMaxAgeSeconds("0")).toBe(DEFAULT_SESSION_MAX_AGE_SECONDS);
        expect(resolveSessionMaxAgeSeconds("-5")).toBe(DEFAULT_SESSION_MAX_AGE_SECONDS);
        expect(resolveSessionMaxAgeSeconds("1.5")).toBe(DEFAULT_SESSION_MAX_AGE_SECONDS);
        expect(resolveRoleRefreshSeconds("abc")).toBe(DEFAULT_ROLE_REFRESH_SECONDS);
    });
});

describe("refreshTokenRole", () => {
    it("skips the DB while the cached role is fresh", async () => {
        const users = makeUsersModel({ role: "banned" });
        const token = makeToken({ roleCheckedAt: NOW - 1000 });

        await expect(refreshTokenRole(token, users, REFRESH_SECONDS, NOW)).resolves.toBe(token);
        expect(users.findOne).not.toHaveBeenCalled();
    });

    it("picks up a ban once the cached role is stale", async () => {
        const users = makeUsersModel({ role: "banned" });

        const next = await refreshTokenRole(makeToken(), users, REFRESH_SECONDS, NOW);

        // Same key as the per-request guard: the immutable _id, not account.
        expect(users.findOne).toHaveBeenCalledWith({ _id: USER_ID });
        expect(next).toEqual(expect.objectContaining({ role: "banned", roleCheckedAt: NOW }));
    });

    it("refreshes legacy tokens without a timestamp", async () => {
        const users = makeUsersModel({ role: "owner" });
        const next = await refreshTokenRole(
            makeToken({ roleCheckedAt: undefined }),
            users,
            REFRESH_SECONDS,
            NOW,
        );
        expect(next.role).toBe("owner");
    });

    it("clears the role of a deleted user", async () => {
        const next = await refreshTokenRole(makeToken(), makeUsersModel(null), REFRESH_SECONDS, NOW);
        expect(next.role).toBeNull();
    });

    it("clears the role of a token without a valid user id, without querying", async () => {
        const users = makeUsersModel({ role: "owner" });
        const next = await refreshTokenRole(makeToken({ id: undefined }), users, REFRESH_SECONDS, NOW);
        expect(next.role).toBeNull();
        expect(users.findOne).not.toHaveBeenCalled();
    });

    it("keeps the token and retries later when the DB fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const users = { findOne: vi.fn<AuthUsersModel["findOne"]>(async () => { throw new Error("db down"); }) };
        const token = makeToken();

        await expect(refreshTokenRole(token, users, REFRESH_SECONDS, NOW)).resolves.toBe(token);
    });
});

describe("buildAuthOptions session policy", () => {
    const env = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };

    it("sets an explicit session maxAge (default 7 days, env-overridable)", () => {
        const build = (extra = {}) =>
            buildAuthOptions({ basicModels: makeAuthModels(), userAccounts: makeUserAccounts(null), env: { ...env, ...extra } });

        expect(build().session?.maxAge).toBe(DEFAULT_SESSION_MAX_AGE_SECONDS);
        expect(build({ AUTH_SESSION_MAX_AGE_SECONDS: "86400" }).session?.maxAge).toBe(86400);
    });

    it("jwt callback re-reads a stale system role (demotion takes effect)", async () => {
        const users = makeUsersModel({ role: "banned" });
        const options = buildAuthOptions({
            basicModels: makeAuthModels({ users }),
            userAccounts: makeUserAccounts(null),
            env,
        });

        const token = await callbackOf(options, "jwt")(refreshJwtParams(makeToken({ roleCheckedAt: 0 })));

        expect(token).toEqual(expect.objectContaining({ role: "banned" }));
        expect(users.findOne).toHaveBeenCalledTimes(1);
    });

    function makeSignInOptions(dbUser: AuthUserRecord | null) {
        return buildAuthOptions({
            basicModels: makeAuthModels({ users: makeUsersModel(dbUser) }),
            userAccounts: makeUserAccounts(dbUser),
            env,
        });
    }

    const signInArgs: Parameters<Callbacks["signIn"] & {}>[0] = {
        user: { email: "member@example.com" },
        account: { provider: "email-login", type: "credentials", providerAccountId: "member@example.com" },
    };

    it("signIn refuses a banned user", async () => {
        const options = makeSignInOptions({ _id: USER_ID, role: "banned" });
        await expect(callbackOf(options, "signIn")(signInArgs)).resolves.toBe(false);
    });

    it("signIn still admits a regular user", async () => {
        const options = makeSignInOptions({ _id: USER_ID, role: "user" });
        await expect(callbackOf(options, "signIn")(signInArgs)).resolves.toBe(true);
    });
});
