/**
 * In-memory `users` collection behind `UserAccountDeps`, with the filter
 * shapes the resolver sends (exact `account`, `$regex` + `$options`) and a
 * unique index on `account`. Test helper (not a test file).
 */
import { vi } from "vitest";
import type { UserAccountDeps, UserAccountRecord } from "../lib/userAccountResolver";

type StoredUser = UserAccountRecord & { _id: string; account: string };

function matches(user: StoredUser, filter: Record<string, unknown>): boolean {
    const condition = filter.account;
    if (typeof condition === "string") return user.account === condition;
    const { $regex, $options } = condition as { $regex: string; $options?: string };
    return new RegExp($regex, $options).test(user.account);
}

function duplicateKeyError(): Error & { code: number } {
    return Object.assign(new Error("E11000 duplicate key error"), { code: 11000 });
}

export function makeFakeUsersCollection(initial: Array<Partial<StoredUser> & { account: string }> = []) {
    let nextId = 1;
    const users: StoredUser[] = initial.map((user) => ({
        _id: `64b0000000000000000000${String(nextId++).padStart(2, "0")}`,
        role: "user",
        name: "legacy",
        image: "",
        ...user,
    }));
    const deps: UserAccountDeps & {
        findUsers: ReturnType<typeof vi.fn<UserAccountDeps["findUsers"]>>;
        createUser: ReturnType<typeof vi.fn<UserAccountDeps["createUser"]>>;
        setUserAccount: ReturnType<typeof vi.fn<UserAccountDeps["setUserAccount"]>>;
    } = {
        findUsers: vi.fn(async (filter, limit) => users.filter((u) => matches(u, filter)).slice(0, limit).map((u) => ({ ...u }))),
        createUser: vi.fn(async (values) => {
            const account = String(values.account);
            if (users.some((u) => u.account === account)) throw duplicateKeyError();
            const created: StoredUser = { ...values, _id: `64b00000000000000000ff${String(nextId++).padStart(2, "0")}`, account };
            users.push(created);
            return { ...created };
        }),
        setUserAccount: vi.fn(async (userId, account) => {
            if (users.some((u) => u.account === account && u._id !== userId)) throw duplicateKeyError();
            const user = users.find((u) => u._id === userId);
            if (user) user.account = account;
        }),
        logError: vi.fn(),
    };
    return { users, deps };
}
