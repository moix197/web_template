import { describe, it, expect, vi } from "vitest";
import {
    DEFAULT_ROLE_REFRESH_SECONDS,
    DEFAULT_SESSION_MAX_AGE_SECONDS,
    refreshTokenRole,
    resolveRoleRefreshSeconds,
    resolveSessionMaxAgeSeconds,
} from "../server/sessionPolicy";
import { buildAuthOptions, type AuthUserRecord, type UserAccountResolver } from "../server/buildAuthOptions";

const NOW = 1_700_000_000_000;
const USER_ID = "64b7f0c2a1b2c3d4e5f60720";
const REFRESH_SECONDS = 300;

function makeToken(overrides: Record<string, unknown> = {}) {
    return {
        id: USER_ID,
        account: "member@example.com",
        email: "member@example.com",
        role: "user",
        roleCheckedAt: NOW - REFRESH_SECONDS * 1000 - 1,
        ...overrides,
    };
}

function makeUsersModel(user: unknown) {
    return { findOne: vi.fn(async () => user) };
}

function makeUserAccounts(user: unknown): UserAccountResolver {
    const record = user as AuthUserRecord | null;
    return {
        findByEmail: vi.fn(async () => record),
        findOrCreateByEmail: vi.fn(async () => record),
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
        const users = { findOne: vi.fn(async () => { throw new Error("db down"); }) };
        const token = makeToken();

        await expect(refreshTokenRole(token, users, REFRESH_SECONDS, NOW)).resolves.toBe(token);
    });
});

describe("buildAuthOptions session policy", () => {
    const env = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };

    it("sets an explicit session maxAge (default 7 days, env-overridable)", () => {
        const build = (extra = {}) =>
            buildAuthOptions({ basicModels: {}, userAccounts: makeUserAccounts(null), env: { ...env, ...extra } });

        expect(build().session?.maxAge).toBe(DEFAULT_SESSION_MAX_AGE_SECONDS);
        expect(build({ AUTH_SESSION_MAX_AGE_SECONDS: "86400" }).session?.maxAge).toBe(86400);
    });

    it("jwt callback re-reads a stale system role (demotion takes effect)", async () => {
        const users = makeUsersModel({ role: "banned" });
        const options = buildAuthOptions({
            basicModels: { users },
            userAccounts: makeUserAccounts(null),
            env,
        });

        const token = await (options.callbacks!.jwt as any)({
            token: makeToken({ roleCheckedAt: 0 }),
        });

        expect(token.role).toBe("banned");
        expect(users.findOne).toHaveBeenCalledTimes(1);
    });

    function makeSignInOptions(dbUser: unknown) {
        return buildAuthOptions({
            basicModels: { users: makeUsersModel(dbUser) },
            userAccounts: makeUserAccounts(dbUser),
            env,
        });
    }

    const signInArgs = {
        user: { email: "member@example.com" },
        account: { provider: "email-login", type: "credentials" },
    };

    it("signIn refuses a banned user", async () => {
        const options = makeSignInOptions({ _id: USER_ID, role: "banned" });
        await expect((options.callbacks!.signIn as any)(signInArgs)).resolves.toBe(false);
    });

    it("signIn still admits a regular user", async () => {
        const options = makeSignInOptions({ _id: USER_ID, role: "user" });
        await expect((options.callbacks!.signIn as any)(signInArgs)).resolves.toBe(true);
    });
});
