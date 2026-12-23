import { describe, it, expect, vi } from "vitest";
import {
    AmbiguousAccountError,
    findOrCreateUserByEmail,
    findUserByEmail,
    isLegacyAccountCheckEnabled,
    legacyAccountFilter,
} from "../lib/userAccountResolver";
import { makeFakeUsersCollection } from "./fakeUsersCollection";

const EMAIL_DEFAULTS = { accountType: "email" as const, name: "bob", image: "" };

describe("findOrCreateUserByEmail", () => {
    // Regression: the normalised (lowercase) lookup missed a legacy
    // `Bob@X.com` row and created a new, empty user (memberships lost).
    it("signs a legacy mixed-case row in to the SAME user and normalises its account", async () => {
        const { users, deps } = makeFakeUsersCollection([{ account: "Bob@X.com" }]);
        const legacyId = users[0]!._id;

        const user = await findOrCreateUserByEmail("bob@x.com", EMAIL_DEFAULTS, deps);

        expect(user._id).toBe(legacyId);
        expect(user.account).toBe("bob@x.com");
        expect(deps.createUser).not.toHaveBeenCalled();
        expect(deps.setUserAccount).toHaveBeenCalledWith(legacyId, "bob@x.com");
        expect(users).toHaveLength(1);
        expect(users[0]!.account).toBe("bob@x.com");
    });

    it("finds the normalised row first, then checks it has no case-insensitive twin", async () => {
        const { users, deps } = makeFakeUsersCollection([{ account: "bob@x.com" }]);

        const user = await findOrCreateUserByEmail("  BOB@x.com ", EMAIL_DEFAULTS, deps);

        expect(user._id).toBe(users[0]!._id);
        expect(deps.findUsers).toHaveBeenNthCalledWith(1, { account: "bob@x.com" }, 1);
        expect(deps.findUsers).toHaveBeenNthCalledWith(2, legacyAccountFilter("bob@x.com"), expect.any(Number));
        expect(deps.setUserAccount).not.toHaveBeenCalled();
    });

    it("skips the twin check when it is switched off", async () => {
        const { users, deps } = makeFakeUsersCollection([{ account: "bob@x.com" }]);
        deps.checkExactMatchDuplicates = () => false;

        const user = await findOrCreateUserByEmail("bob@x.com", EMAIL_DEFAULTS, deps);

        expect(user._id).toBe(users[0]!._id);
        expect(deps.findUsers).toHaveBeenCalledTimes(1);
    });

    // Regression: an exact hit returned early, so a legacy `Bob@X.com`
    // (holding the memberships) beside an empty `bob@x.com` was never seen.
    it("refuses an exact hit that has a legacy mixed-case twin", async () => {
        const { users, deps } = makeFakeUsersCollection([{ account: "Bob@X.com" }, { account: "bob@x.com" }]);

        await expect(findOrCreateUserByEmail("bob@x.com", EMAIL_DEFAULTS, deps)).rejects.toBeInstanceOf(
            AmbiguousAccountError,
        );
        expect(deps.createUser).not.toHaveBeenCalled();
        expect(deps.setUserAccount).not.toHaveBeenCalled();
        expect(deps.logError).toHaveBeenCalledWith(expect.stringContaining("several users"), {
            userIds: users.map((u) => u._id),
        });
        expect(JSON.stringify(vi.mocked(deps.logError!).mock.calls)).not.toMatch(/bob@/i);
    });

    it("refuses (no user created, none picked) when several rows match case-insensitively", async () => {
        const { users, deps } = makeFakeUsersCollection([{ account: "Bob@X.com" }, { account: "BOB@x.com " }]);

        await expect(findOrCreateUserByEmail("bob@x.com", EMAIL_DEFAULTS, deps)).rejects.toBeInstanceOf(
            AmbiguousAccountError,
        );
        expect(deps.createUser).not.toHaveBeenCalled();
        expect(deps.setUserAccount).not.toHaveBeenCalled();
        expect(deps.logError).toHaveBeenCalledWith(expect.stringContaining("several users"), {
            userIds: users.map((u) => u._id),
        });
        // ids only: no email in the log
        expect(JSON.stringify(vi.mocked(deps.logError!).mock.calls)).not.toMatch(/bob@/i);
    });

    it("creates a new user with the normalised email", async () => {
        const { users, deps } = makeFakeUsersCollection();

        const user = await findOrCreateUserByEmail("  New.User@Example.COM ", EMAIL_DEFAULTS, deps);

        expect(deps.createUser).toHaveBeenCalledWith(expect.objectContaining({ account: "new.user@example.com", accountType: "email" }));
        expect(user.account).toBe("new.user@example.com");
        expect(users).toHaveLength(1);
    });

    it("still signs in when rewriting the legacy account fails (unique-index race)", async () => {
        const { users, deps } = makeFakeUsersCollection([{ account: "Bob@X.com" }]);
        deps.setUserAccount.mockRejectedValueOnce(Object.assign(new Error("E11000"), { code: 11000 }));

        const user = await findOrCreateUserByEmail("bob@x.com", EMAIL_DEFAULTS, deps);

        expect(user._id).toBe(users[0]!._id);
        expect(user.account).toBe("Bob@X.com");
        expect(deps.createUser).not.toHaveBeenCalled();
        expect(deps.logError).toHaveBeenCalledWith(expect.any(String), { userId: users[0]!._id, duplicate: true });
    });

    it("returns the row a concurrent first sign-in created (duplicate key on create)", async () => {
        const { users, deps } = makeFakeUsersCollection();
        const winner = { _id: "64b0000000000000000000aa", account: "bob@x.com" };
        deps.createUser.mockImplementationOnce(async () => {
            users.push({ ...winner });
            throw Object.assign(new Error("E11000"), { code: 11000 });
        });

        await expect(findOrCreateUserByEmail("bob@x.com", EMAIL_DEFAULTS, deps)).resolves.toEqual(
            expect.objectContaining({ _id: winner._id }),
        );
    });

    it("propagates other create errors", async () => {
        const { deps } = makeFakeUsersCollection();
        deps.createUser.mockRejectedValueOnce(new Error("db down"));
        await expect(findOrCreateUserByEmail("bob@x.com", EMAIL_DEFAULTS, deps)).rejects.toThrow("db down");
    });
});

describe("findUserByEmail", () => {
    it("returns null without creating anything", async () => {
        const { deps } = makeFakeUsersCollection([{ account: "other@x.com" }]);
        await expect(findUserByEmail("bob@x.com", deps)).resolves.toBeNull();
        expect(deps.createUser).not.toHaveBeenCalled();
    });
});

describe("isLegacyAccountCheckEnabled", () => {
    // Regression: on by default, every sign-in of a new project scanned `users`.
    it("is off unless explicitly set to on", () => {
        expect(isLegacyAccountCheckEnabled(undefined)).toBe(false);
        expect(isLegacyAccountCheckEnabled("")).toBe(false);
        expect(isLegacyAccountCheckEnabled("off")).toBe(false);
        expect(isLegacyAccountCheckEnabled("true")).toBe(false);
        expect(isLegacyAccountCheckEnabled(" ON ")).toBe(true);
    });
});

describe("legacyAccountFilter", () => {
    it("is an anchored, fully escaped, case-insensitive match", () => {
        const filter = legacyAccountFilter("a.b+c@x.com") as { account: { $regex: string; $options: string } };
        const regex = new RegExp(filter.account.$regex, filter.account.$options);

        expect(filter.account.$options).toBe("i");
        expect(regex.test("A.B+C@X.COM")).toBe(true);
        expect(regex.test(" a.b+c@x.com ")).toBe(true);
        expect(regex.test("aXb+c@x.com")).toBe(false); // "." is literal
        expect(regex.test("a.bbc@x.com")).toBe(false); // "+" is literal
        expect(regex.test("za.b+c@x.com")).toBe(false);
        expect(regex.test("a.b+c@x.com.evil")).toBe(false);
    });
});
