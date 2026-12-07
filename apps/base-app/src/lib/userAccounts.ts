// Server-only wiring of the user account resolver to the db helpers.
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";
import {
    findOrCreateUserByEmail,
    findUserByEmail,
    isLegacyAccountCheckEnabled,
    type NewUserDefaults,
    type UserAccountDeps,
    type UserAccountRecord,
} from "@/lib/userAccountResolver";

export const userAccountDeps: UserAccountDeps = {
    findUsers: async (filter, limit) =>
        getDataFromDb({ category: "users", data: filter, models: basicModels, limit }),
    createUser: async (values) => addItemToDb({ category: "users", data: values, models: basicModels }),
    setUserAccount: async (userId, account) => {
        await updateItemFromDb({ id: userId, category: "users", data: { account }, models: basicModels });
    },
    checkExactMatchDuplicates: () => isLegacyAccountCheckEnabled(),
};

/** Resolver handed to `createAuth` (NextAuth signIn / jwt callbacks). */
export const authUserAccounts = {
    findByEmail: (email: string): Promise<UserAccountRecord | null> => findUserByEmail(email, userAccountDeps),
    findOrCreateByEmail: (email: string, defaults: NewUserDefaults): Promise<UserAccountRecord> =>
        findOrCreateUserByEmail(email, defaults, userAccountDeps),
};
