#!/usr/bin/env node
/**
 * Lists the platform subscriptions the unpaid-active sweep would lapse: paid,
 * non-comp, non-trial SYSTEM subscriptions still `active` more than
 * SUBSCRIPTION_UNPAID_GRACE_DAYS (default 3) after `currentPeriodEnd`, with
 * no verified paid platform invoice covering a later period
 * (`findUnpaidActiveSubscriptions`, @moix197/payments). Report only: nothing
 * is changed. Run it before setting SUBSCRIPTION_UNPAID_SWEEP=enforce.
 *
 *   npx tsx scripts/find-unpaid-active-subscriptions.ts
 *
 * (from apps/base-app; or `npm run subscriptions:find-unpaid-active -w web_template`)
 * Needs the root .env (MONGODB_URI, DB_NAME, SYSTEM_TENANT_ID).
 */

// Load environment variables FIRST, before any other imports
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { connectToDatabase, getDataFromDb, setDatabaseConfig } from "@moix197/db/server";
import { findUnpaidActiveSubscriptions, resolveUnpaidGraceDays, resolveUnpaidSweepMode } from "@moix197/payments/server";
import type { SubscriptionDoc } from "@moix197/payments/server";
import { basicModels } from "../src/data/models/models";

function formatCandidate(sub: SubscriptionDoc): string {
    const periodEnd = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toISOString() : "-";
    return `subscription ${String(sub._id)}  tenant ${String(sub.parent_id)}  plan "${sub.planName ?? "-"}"  ${sub.price ?? "-"} ${sub.currency ?? ""}  currentPeriodEnd ${periodEnd}  billTo ${sub.billToDisplay?.email ?? "-"}`;
}

async function main(): Promise<void> {
    const dbName = process.env.DB_NAME;
    const systemTenantId = process.env.SYSTEM_TENANT_ID;
    if (!dbName) throw new Error("DB_NAME environment variable is required");
    if (!systemTenantId) throw new Error("SYSTEM_TENANT_ID environment variable is required");
    setDatabaseConfig(dbName);
    await connectToDatabase();

    const graceDays = resolveUnpaidGraceDays();
    const candidates = await findUnpaidActiveSubscriptions({ systemTenantId, getDataFromDb, models: basicModels, graceDays });
    console.log(`Unpaid active subscriptions (grace ${graceDays} day(s); sweep mode now: ${resolveUnpaidSweepMode()}): ${candidates.length}`);
    for (const sub of candidates) console.log(formatCandidate(sub));
}

main()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
        console.error(error);
        process.exit(1);
    });
