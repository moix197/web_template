#!/usr/bin/env node
/**
 * System Initialization Seed Script
 *
 * This script creates the initial system tenant, owner user, and their relationship.
 * It should only be run once during initial deployment.
 *
 * Safety features:
 * - Idempotent (safe to run multiple times)
 * - Checks for existing owner user before running
 * - Checks for existing system tenant before running
 * - Validates all required environment variables
 */

// Load environment variables FIRST, before any other imports
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

// Now import database modules (they will read the env vars)
import {
    connectToDatabase,
    addItemToDb,
    checkIfItemExistsOnDb,
    setDatabaseConfig,
} from "@moix197/db/server";
import { basicModels } from "../src/data/models/models";
import type { IdLike } from "@moix197/helpers";

/** A stored row this script logs or links by `_id` (other fields only printed). */
interface SeedRow {
    _id: IdLike;
    [field: string]: unknown;
}

// Required environment variables
const REQUIRED_ENV_VARS = [
    "SYSTEM_OWNER_EMAIL",
    "SYSTEM_OWNER_NAME",
    "SYSTEM_TENANT_NAME",
    "SYSTEM_TENANT_SLUG",
    "SYSTEM_USER_IMAGE",
];

/**
 * Validate that all required environment variables are present
 */
function validateEnvironment(): void {
    console.log("🔍 Validating environment variables...");

    const missing = REQUIRED_ENV_VARS.filter(
        (varName) => !process.env[varName],
    );

    if (missing.length > 0) {
        console.error("❌ Missing required environment variables:");
        missing.forEach((varName) => console.error(`   - ${varName}`));
        process.exit(1);
    }

    console.log("✅ All required environment variables present\n");
}

/**
 * Check if an owner user already exists
 */
async function checkExistingOwner(): Promise<boolean> {
    console.log("🔍 Checking for existing owner user...");

    const existingOwner = await checkIfItemExistsOnDb<SeedRow>({
        category: "users",
        data: { role: "owner" },
        models: basicModels,
        skipNotFound: true,
    });

    if (existingOwner) {
        console.log("⚠️  Owner user already exists:");
        console.log(`   Email: ${existingOwner.account}`);
        console.log(`   ID: ${existingOwner._id}`);
        console.log(
            "\n✋ Skipping system initialization - system already set up\n",
        );
        return true;
    }

    console.log("✅ No owner user found, proceeding...\n");
    return false;
}

/**
 * Check if a system tenant already exists
 */
async function checkExistingSystemTenant(): Promise<boolean> {
    console.log("🔍 Checking for existing system tenant...");

    const existingTenant = await checkIfItemExistsOnDb<SeedRow>({
        category: "tenants",
        data: {
            $or: [{ isSystem: true }, { slug: process.env.SYSTEM_TENANT_SLUG }],
        },
        models: basicModels,
        skipNotFound: true,
    });

    if (existingTenant) {
        console.log("⚠️  System tenant already exists:");
        console.log(`   Name: ${existingTenant.name}`);
        console.log(`   Slug: ${existingTenant.slug}`);
        console.log(`   ID: ${existingTenant._id}`);
        console.log(
            "\n✋ Skipping system initialization - system already set up\n",
        );
        return true;
    }

    console.log("✅ No system tenant found, proceeding...\n");
    return false;
}

/**
 * Create the system tenant
 */
async function createSystemTenant() {
    console.log("📦 Creating system tenant...");

    const tenant = await addItemToDb<SeedRow>({
        category: "tenants",
        data: {
            name: process.env.SYSTEM_TENANT_NAME,
            slug: process.env.SYSTEM_TENANT_SLUG,
            isSystem: true,
            industry: "system",
            plan: "unlimited",
            status: "active",
            features: [],
        },
        models: basicModels,
    });

    console.log(
        `✅ System tenant created: ${tenant.slug} (ID: ${tenant._id})\n`,
    );
    return tenant;
}

/**
 * Create the system owner user
 */
async function createSystemOwner() {
    console.log("👤 Creating system owner user...");

    const user = await addItemToDb<SeedRow>({
        category: "users",
        data: {
            account: process.env.SYSTEM_OWNER_EMAIL,
            name: process.env.SYSTEM_OWNER_NAME,
            role: "owner",
            accountType: "email",
            image: process.env.SYSTEM_USER_IMAGE,
        },
        models: basicModels,
    });

    console.log(`✅ System owner created: ${user.account} (ID: ${user._id})\n`);
    return user;
}

/**
 * Create the UserTenant relationship
 */
async function createUserTenantRelationship(userId: IdLike, tenantId: IdLike) {
    console.log("🔗 Creating UserTenant relationship...");

    const userTenant = await addItemToDb<SeedRow>({
        category: "userTenants",
        data: {
            userId: userId,
            tenantId: tenantId,
            role: "owner",
            status: "active",
            display: {
                email: process.env.SYSTEM_OWNER_EMAIL,
                name: process.env.SYSTEM_OWNER_NAME,
            },
        },
        models: basicModels,
    });

    console.log(`✅ UserTenant relationship created (ID: ${userTenant._id})\n`);
    return userTenant;
}

/**
 * Create the FREE plan
 */
async function createFreePlan(tenantId: IdLike) {
    console.log("💳 Creating FREE plan...");

    const plan = await addItemToDb<SeedRow>({
        category: "plans",
        data: {
            code: "FREE",
            name: "Free Tier",
            price: 0,
            discount: 0,
            tax: 0,
            totalPrice: 0,
            currency: "usd",
            interval: "unlimited",
            status: "active",
            ownerType: "system",
            targetType: "tenant",
            tenantId: tenantId,
        },
        models: basicModels,
    });

    console.log(`✅ FREE plan created (ID: ${plan._id})\n`);
    return plan;
}

/**
 * Create the PREMIUM plan
 */
async function createPremiumPlan(tenantId: IdLike) {
    console.log("💳 Creating PREMIUM plan...");

    const basePrice = 250;
    const discountPercent = 20;
    const discountAmount = basePrice * (discountPercent / 100);
    const totalPrice = basePrice - discountAmount;

    const plan = await addItemToDb<SeedRow>({
        category: "plans",
        data: {
            code: "PREMIUMT",
            name: "Premium Team Tier",
            price: basePrice,
            discount: discountPercent,
            tax: 0,
            totalPrice: totalPrice,
            currency: "usd",
            interval: "month",
            status: "active",
            ownerType: "system",
            targetType: "tenant",
            tenantId: tenantId,
        },
        models: basicModels,
    });

    console.log(`✅ PREMIUM plan created (ID: ${plan._id})\n`);
    return plan;
}

/**
 * Main execution function
 */
async function main() {
    try {
        console.log("\n🚀 Starting system initialization...\n");

        // Step 1: Validate environment
        validateEnvironment();

        // Step 2: Set database config and connect
        console.log("🔌 Connecting to database...");
        const dbName = process.env.DB_NAME;
        if (!dbName) {
            throw new Error("DB_NAME environment variable is required");
        }
        setDatabaseConfig(dbName);
        await connectToDatabase();
        console.log("✅ Database connected\n");

        // Step 3: Check for existing owner
        const ownerExists = await checkExistingOwner();
        if (ownerExists) {
            process.exit(0);
        }

        // Step 4: Check for existing system tenant
        const tenantExists = await checkExistingSystemTenant();
        if (tenantExists) {
            process.exit(0);
        }

        // Step 5: Create system tenant
        const tenant = await createSystemTenant();

        // Step 6: Create system owner user
        const user = await createSystemOwner();

        // Step 7: Create UserTenant relationship
        await createUserTenantRelationship(user._id, tenant._id);

        // Step 8: Create FREE plan
        const freePlan = await createFreePlan(tenant._id);

        // Step 9: Create PREMIUM plan
        const premiumPlan = await createPremiumPlan(tenant._id);

        // Success!
        console.log("🎉 System initialization complete!\n");
        console.log("📋 Summary:");
        console.log(`   Tenant: ${tenant.name} (${tenant.slug})`);
        console.log(`   Owner: ${user.name} (${user.account})`);
        console.log(`   Tenant ID: ${tenant._id}`);
        console.log(`   User ID: ${user._id}`);
        console.log(`   FREE Plan ID: ${freePlan._id}`);
        console.log(`   PREMIUM Plan ID: ${premiumPlan._id}\n`);

        process.exit(0);
    } catch (error) {
        console.error("\n❌ Error during system initialization:");
        console.error(error);
        process.exit(1);
    }
}

// Run the script
main();
