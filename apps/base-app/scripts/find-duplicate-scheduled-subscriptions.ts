#!/usr/bin/env node
/**
 * Lists tenants with more than one `scheduled` subscription (same tenantId +
 * parent_id). The Subscription model's partial unique index on
 * { tenantId, parent_id } (status "scheduled") fails to build while any exist.
 * Report only: nothing is changed; resolve the duplicates by hand.
 *
 *   npx tsx scripts/find-duplicate-scheduled-subscriptions.ts
 *
 * (from apps/base-app; or `npm run subscriptions:find-duplicate-scheduled`)
 * Needs the root .env (MONGODB_URI, DB_NAME).
 */

// Load environment variables FIRST, before any other imports
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { connectToDatabase, getDataFromDb, setDatabaseConfig } from "@moix197/db/server";
import { basicModels } from "../src/data/models/models";
import {
    findDuplicateScheduledSubscriptions,
    formatDuplicateScheduledReport,
    type ScheduledSubscriptionRow,
} from "../src/lib/duplicateScheduledSubscriptions";

async function main(): Promise<void> {
    const dbName = process.env.DB_NAME;
    if (!dbName) throw new Error("DB_NAME environment variable is required");
    setDatabaseConfig(dbName);
    await connectToDatabase();

    const rows = await getDataFromDb<ScheduledSubscriptionRow>({
        category: "subscriptions",
        data: { status: "scheduled" },
        models: basicModels,
        select: ["_id", "tenantId", "parent_id"],
        unbounded: true,
    });
    for (const line of formatDuplicateScheduledReport(findDuplicateScheduledSubscriptions(rows))) console.log(line);
}

main()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
        console.error(error);
        process.exit(1);
    });
