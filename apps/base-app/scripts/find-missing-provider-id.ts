#!/usr/bin/env node
/**
 * Lists the platform subscriptions the payment provider may still bill without
 * us being able to stop it. Report only: nothing is changed.
 *
 *  1. Paid subscriptions whose provider subscription id is lost
 *     (`getMissingProviderIdQuery`, @moix197/payments).
 *  2. Ended, billed subscriptions with a stored id whose cancellation at the
 *     provider was never confirmed (`getUnconfirmedProviderCancelQuery`).
 *
 * For each: find the customer in the provider's dashboard by the bill-to
 * email, cancel the subscription there if it still runs, then run "Confirm
 * cancelled at provider" on the billing operations page. An ended row that was
 * never billed is usually a checkout nobody completed.
 *
 *   npx tsx scripts/find-missing-provider-id.ts
 *
 * (from apps/base-app; or `npm run subscriptions:find-missing-provider-id -w web_template`)
 * Needs the root .env (MONGODB_URI, DB_NAME, SYSTEM_TENANT_ID).
 */

// Load environment variables FIRST, before any other imports
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { connectToDatabase, getDataFromDb, setDatabaseConfig } from "@moix197/db/server";
import {
    executeSubscriptionQuery,
    getMissingProviderIdQuery,
    getUnconfirmedProviderCancelQuery,
} from "@moix197/payments/server";
import type { SubscriptionDoc } from "@moix197/payments/server";
import { basicModels } from "../src/data/models/models";

function formatRow(sub: SubscriptionDoc): string {
    const periodEnd = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toISOString() : "-";
    const lastBilled = sub.lastBilledAt ? new Date(sub.lastBilledAt).toISOString() : "never recorded";
    return `${sub.status}  subscription ${String(sub._id)}  tenant ${String(sub.parent_id)}  plan "${sub.planName ?? "-"}"  ${sub.price ?? "-"} ${sub.currency ?? ""}  currentPeriodEnd ${periodEnd}  lastBilled ${lastBilled}  billTo ${sub.billToDisplay?.email ?? "-"}`;
}

function printRows(title: string, rows: SubscriptionDoc[]): void {
    console.log(`${title}: ${rows.length}`);
    // Grouped by status, so the live ones stand together.
    for (const sub of [...rows].sort((a, b) => a.status.localeCompare(b.status))) console.log(formatRow(sub));
}

async function main(): Promise<void> {
    const dbName = process.env.DB_NAME;
    const systemTenantId = process.env.SYSTEM_TENANT_ID;
    if (!dbName) throw new Error("DB_NAME environment variable is required");
    if (!systemTenantId) throw new Error("SYSTEM_TENANT_ID environment variable is required");
    setDatabaseConfig(dbName);
    await connectToDatabase();

    printRows(
        "Paid subscriptions without a provider subscription id",
        await executeSubscriptionQuery(getMissingProviderIdQuery, systemTenantId, getDataFromDb, basicModels),
    );
    printRows(
        "Ended subscriptions whose provider cancellation was never confirmed",
        await executeSubscriptionQuery(getUnconfirmedProviderCancelQuery, systemTenantId, getDataFromDb, basicModels),
    );
}

main()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
        console.error(error);
        process.exit(1);
    });
