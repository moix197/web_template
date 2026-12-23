#!/usr/bin/env node
/**
 * Reports users.account values that are not normalised (trim + lowercase)
 * and case-insensitive collisions (several users for one address). With
 * --apply, rewrites the NON-colliding ones to the normalised form.
 * Collisions are never touched: merge or rename them by hand (sign-in
 * refuses those addresses until then).
 *
 * Dry run by default; idempotent (a second --apply finds nothing to do).
 * Prints user ids and normalised addresses only (never the stored value).
 * While it still reports any, set AUTH_LEGACY_ACCOUNT_CHECK=on so sign-in
 * looks for a colliding twin; at 0 collisions and 0 rewrites it can go.
 *
 *   npx tsx scripts/normalize-user-accounts.ts            # report only
 *   npx tsx scripts/normalize-user-accounts.ts --apply    # report + rewrite
 *
 * (from apps/base-app; or `npm run users:normalize-accounts -- --apply`)
 * Needs the root .env (DB_CONN_STRING, DB_NAME).
 */

// Load environment variables FIRST, before any other imports
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { connectToDatabase, getDataFromDb, setDatabaseConfig, updateItemFromDb } from "@moix197/db/server";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { basicModels } from "../src/data/models/models";
import {
    formatAccountNormalisationPlan,
    planAccountNormalisation,
    type AccountNormalisationPlan,
    type AccountRow,
} from "../src/lib/accountNormalisationPlan";

const APPLY = process.argv.includes("--apply");

function printPlan(plan: AccountNormalisationPlan): void {
    for (const line of formatAccountNormalisationPlan(plan)) console.log(line);
}

async function applyRewrites(plan: AccountNormalisationPlan): Promise<void> {
    let done = 0;
    for (const r of plan.rewrites) {
        try {
            await updateItemFromDb({ id: r.userId, category: "users", data: { account: r.to }, models: basicModels });
            done += 1;
        } catch (error) {
            // e.g. a user with the normalised account was created meanwhile
            console.error(`  skipped ${r.userId}: ${readProperty(error, "message")}`);
        }
    }
    console.log(`Rewrote ${done} of ${plan.rewrites.length}.`);
}

async function main(): Promise<void> {
    const dbName = process.env.DB_NAME;
    if (!dbName) throw new Error("DB_NAME environment variable is required");
    setDatabaseConfig(dbName);
    await connectToDatabase();

    const rows = await getDataFromDb<AccountRow>({
        category: "users",
        data: {},
        models: basicModels,
        select: ["_id", "account"],
        unbounded: true,
    });
    const plan = planAccountNormalisation(rows);
    printPlan(plan);

    if (!APPLY) {
        console.log("Dry run: nothing changed. Re-run with --apply to rewrite the non-colliding accounts.");
        return;
    }
    await applyRewrites(plan);
}

main()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
        console.error(error);
        process.exit(1);
    });
