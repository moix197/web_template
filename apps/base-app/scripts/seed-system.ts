#!/usr/bin/env node
/**
 * System seed (optional): runs the same race-safe bootstrap the app runs on
 * its first request (src/lib/systemBootstrap.ts) and prints the resolved ids.
 *
 * - Fresh database: creates the system tenant, the SYSTEM_OWNER_EMAIL owner
 *   and membership, and the FREE / PREMIUMT plans, exactly once.
 * - Already bootstrapped: writes nothing, prints the ids.
 * - SYSTEM_TENANT_ID set: only verifies it (never creates).
 *
 * Required: DB_NAME, SYSTEM_OWNER_EMAIL. Optional: SYSTEM_OWNER_NAME,
 * SYSTEM_TENANT_NAME, SYSTEM_TENANT_SLUG, SYSTEM_USER_IMAGE.
 */

// Load environment variables FIRST, before any other imports
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { connectToDatabase, setDatabaseConfig } from "@moix197/db/server";
import { createDefaultSystemBootstrapDeps, runSystemBootstrap } from "../src/lib/systemBootstrap";

const REQUIRED_ENV_VARS = ["DB_NAME", "SYSTEM_OWNER_EMAIL"] as const;

function assertRequiredEnv(): void {
    const missing = REQUIRED_ENV_VARS.filter((name) => !process.env[name]?.trim());
    if (missing.length === 0) return;
    console.error(`Missing required environment variables: ${missing.join(", ")}`);
    process.exit(1);
}

async function main() {
    try {
        assertRequiredEnv();
        // Present: `assertRequiredEnv` exits otherwise.
        setDatabaseConfig(process.env.DB_NAME as string);
        await connectToDatabase();

        const { tenantId, defaultPlanId } = await runSystemBootstrap(createDefaultSystemBootstrapDeps());

        console.log("System bootstrap complete.");
        console.log(`SYSTEM_TENANT_ID=${tenantId}`);
        console.log(`SYSTEM_DEFAULT_PLAN_ID=${defaultPlanId ?? ""}`);
        console.log("Setting these in the environment is optional: the app resolves them from the database.");
        process.exit(0);
    } catch (error) {
        console.error("System bootstrap failed:", error instanceof Error ? error.message : error);
        process.exit(1);
    }
}

main();
