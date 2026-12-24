/**
 * Every NextAuth sign-in path (magic link, Google) resolves the user through
 * the shared resolver: a legacy mixed-case `users.account` row signs in to
 * the SAME user, a case-insensitive collision refuses, a new user is created
 * lowercase. (OTP: verifyOtpRoute.test.ts.)
 */
import { describe, it, expect, vi } from "vitest";
import {
    buildAuthOptions,
    type AuthModels,
    type UserAccountResolver,
} from "@moix197/auth/src/server/buildAuthOptions";
import {
    authorizeMagicLink,
    generateMagicLinkToken,
    hashMagicLinkToken,
} from "@moix197/auth/src/server/magicLinkToken";
import { findOrCreateUserByEmail, findUserByEmail } from "../lib/userAccountResolver";
import { makeFakeUsersCollection } from "./fakeUsersCollection";

const env = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };

/** The sign-in paths under test read no model (users come from the resolver). */
function makeUnusedModels(): AuthModels {
    const unused = () => Promise.reject(new Error("unexpected model call"));
    return {
        users: { findOne: unused },
        verificationTokens: { find: unused, deleteOne: unused, deleteMany: unused },
    };
}

function makeAuth(initialUsers: Array<{ account: string }>) {
    const collection = makeFakeUsersCollection(initialUsers);
    const userAccounts: UserAccountResolver = {
        findByEmail: (email, options) => findUserByEmail(email, collection.deps, options),
        findOrCreateByEmail: (email, defaults) => findOrCreateUserByEmail(email, defaults, collection.deps),
    };
    const options = buildAuthOptions({ basicModels: makeUnusedModels(), userAccounts, env });
    type Callback = (params: Record<string, unknown>) => Promise<unknown>;
    return {
        ...collection,
        signIn: options.callbacks!.signIn as unknown as Callback,
        jwt: options.callbacks!.jwt as unknown as Callback,
    };
}

async function magicLinkUser(email: string) {
    const token = generateMagicLinkToken();
    const tokenModel = {
        find: vi.fn(async () => [{ _id: "t1", identifier: email.toLowerCase(), token: await hashMagicLinkToken(token), createdAt: new Date() }]),
        deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
        deleteMany: vi.fn(async () => ({ deletedCount: 0 })),
    };
    return authorizeMagicLink({ email, token }, tokenModel);
}

const EMAIL_ACCOUNT = { provider: "email-login", type: "credentials" };
const GOOGLE_ACCOUNT = { provider: "google", type: "oidc" };

describe("magic link sign-in", () => {
    it("signs a legacy mixed-case row in to the SAME user (jwt carries its id)", async () => {
        const auth = makeAuth([{ account: "Bob@X.com" }]);
        const legacyId = auth.users[0]!._id;
        const user = await magicLinkUser("Bob@X.com");

        await expect(auth.signIn({ user, account: EMAIL_ACCOUNT })).resolves.toBe(true);
        const token = (await auth.jwt({ token: {}, user })) as { id?: string; email?: string };

        expect(token.id).toBe(legacyId);
        expect(token.email).toBe("bob@x.com");
        expect(auth.deps.createUser).not.toHaveBeenCalled();
        expect(auth.users).toHaveLength(1);
    });

    it("refuses sign-in on a case-insensitive collision", async () => {
        const auth = makeAuth([{ account: "Bob@X.com" }, { account: "bob@X.COM" }]);
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const user = await magicLinkUser("bob@x.com");

        await expect(auth.signIn({ user, account: EMAIL_ACCOUNT })).resolves.toBe(false);
        expect(auth.deps.createUser).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it("creates a new user with the lowercase email", async () => {
        const auth = makeAuth([]);
        const user = await magicLinkUser("New@X.com");

        await expect(auth.signIn({ user, account: EMAIL_ACCOUNT })).resolves.toBe(true);
        expect(auth.users).toEqual([expect.objectContaining({ account: "new@x.com", accountType: "email" })]);
    });
});

describe("legacy duplicate check cost", () => {
    const regexLookups = (auth: ReturnType<typeof makeAuth>) =>
        auth.deps.findUsers.mock.calls.filter(([filter]) => typeof filter.account !== "string").length;

    // Regression: signIn (findOrCreateByEmail) and jwt (findByEmail) each ran the duplicate check.
    it("runs one case-insensitive duplicate query per sign-in (signIn + jwt)", async () => {
        const auth = makeAuth([{ account: "bob@x.com" }]);
        const user = await magicLinkUser("bob@x.com");

        await expect(auth.signIn({ user, account: EMAIL_ACCOUNT })).resolves.toBe(true);
        const token = (await auth.jwt({ token: {}, user })) as { id?: string };

        expect(token.id).toBe(auth.users[0]!._id);
        expect(regexLookups(auth)).toBe(1);
    });

    it("still refuses an exact row that has a mixed-case twin", async () => {
        const auth = makeAuth([{ account: "bob@x.com" }, { account: "Bob@X.com" }]);
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const user = await magicLinkUser("bob@x.com");

        await expect(auth.signIn({ user, account: EMAIL_ACCOUNT })).resolves.toBe(false);
        expect(auth.deps.logError).toHaveBeenCalledWith(
            expect.stringContaining("several users match"),
            { userIds: auth.users.map((u) => u._id) },
        );
        expect(auth.deps.createUser).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });
});

describe("Google sign-in", () => {
    const profile = (email: string) => ({ email, name: "Bob", picture: "https://example.com/p.png" });

    it("signs a legacy mixed-case row in to the SAME user", async () => {
        const auth = makeAuth([{ account: "Bob.Smith@Gmail.com" }]);
        const legacyId = auth.users[0]!._id;
        const user = { email: "Bob.Smith@gmail.com", name: "Bob" };

        await expect(
            auth.signIn({ user, account: GOOGLE_ACCOUNT, profile: profile("Bob.Smith@gmail.com") }),
        ).resolves.toBe(true);
        const token = (await auth.jwt({ token: {}, user })) as { id?: string };

        expect(token.id).toBe(legacyId);
        expect(auth.deps.createUser).not.toHaveBeenCalled();
        expect(auth.users[0]!.account).toBe("bob.smith@gmail.com");
    });

    it("refuses sign-in on a case-insensitive collision", async () => {
        const auth = makeAuth([{ account: "Bob@Gmail.com" }, { account: "BOB@gmail.com" }]);
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

        await expect(
            auth.signIn({ user: { email: "bob@gmail.com" }, account: GOOGLE_ACCOUNT, profile: profile("bob@gmail.com") }),
        ).resolves.toBe(false);
        expect(auth.deps.createUser).not.toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it("creates a new user with the lowercase email", async () => {
        const auth = makeAuth([]);

        await expect(
            auth.signIn({ user: { email: "New@Gmail.com" }, account: GOOGLE_ACCOUNT, profile: profile("New@Gmail.com") }),
        ).resolves.toBe(true);
        expect(auth.users).toEqual([expect.objectContaining({ account: "new@gmail.com", accountType: "google" })]);
    });
});
