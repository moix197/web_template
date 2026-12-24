#!/usr/bin/env node
/**
 * `npm run seed:demo -- <industry> --tenant <slug> [--dry-run] [--yes]`
 *
 * Loads `src/industries/<industry>/seed/demo.ts` into one workspace through the
 * db helpers (validated, `tenantId` pinned, idempotent by each item's
 * `matchOn`). Direct DB script: no HTTP, no auth calls, never run implicitly.
 * A database on any host other than localhost / 127.0.0.1 /
 * host.docker.internal / mongo needs `--yes`. The connection string is never
 * printed.
 *
 * Required: DB_CONN_STRING, DB_NAME.
 */

// Load environment variables FIRST, before any other imports
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { format } from "node:util";
import { addItemToDb, connectToDatabase, disconnectDatabase, getDataFromDb, setDatabaseConfig } from "@moix197/db/server";
import { basicModels } from "../src/data/models/models";
import { industryRegistry } from "../src/industries/registry";
import {
    assertSeedableIndustry,
    assertTargetAllowed,
    classifyMongoHost,
    describeTarget,
    findRegisteredIndustry,
    sanitizeError,
    sanitizeText,
    seedDemo,
    type SeedDemoDeps,
    type SeedRow,
} from "./lib/seedDemo";

const USAGE = "Usage: npm run seed:demo -- <industry> --tenant <slug> [--dry-run] [--yes]";

interface ParsedArgs {
    industry: string;
    tenantSlug: string;
    dryRun: boolean;
    yes: boolean;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
    const positional: string[] = [];
    let tenantSlug: string | undefined;
    let dryRun = false;
    let yes = false;
    const args = argv.values();
    for (const arg of args) {
        if (arg === "--tenant") tenantSlug = args.next().value;
        else if (arg === "--dry-run") dryRun = true;
        else if (arg === "--yes") yes = true;
        else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}. ${USAGE}`);
        else positional.push(arg);
    }
    const [industry] = positional;
    if (industry === undefined || positional.length !== 1 || !tenantSlug) throw new Error(USAGE);
    return { industry, tenantSlug, dryRun, yes };
}

function readRequiredEnv(name: "DB_CONN_STRING" | "DB_NAME"): string {
    const value = process.env[name]?.trim();
    if (!value) throw new Error(`Missing required environment variable: ${name}`);
    return value;
}

/** Every console line (including the db package's own connection logs) goes through `sanitizeText`. */
function redactConsole(uri: string): void {
    for (const method of ["log", "info", "warn", "error"] as const) {
        const original = console[method].bind(console);
        console[method] = (...args: unknown[]) => original(sanitizeText(format(...args), uri));
    }
}

function createDeps(): SeedDemoDeps {
    return {
        getDataFromDb: (props) => getDataFromDb<SeedRow>({ ...props, models: basicModels }),
        addItemToDb: (props) => addItemToDb<SeedRow>({ ...props, models: basicModels }),
        getIndustry: (key) => findRegisteredIndustry(industryRegistry.byKey, key),
        // Only reached with a key that passed the key rule and is registered (`assertSeedableIndustry`).
        loadSeed: (key) => import(`../src/industries/${key}/seed/demo`),
        log: (line) => console.log(line),
    };
}

async function main(uri: string): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    const dbName = readRequiredEnv("DB_NAME");
    const hostClass = classifyMongoHost(uri);
    const deps = createDeps();
    assertSeedableIndustry(args.industry, deps);
    console.log(describeTarget({ hostClass, dbName, tenantSlug: args.tenantSlug, industry: args.industry }));
    assertTargetAllowed(hostClass, args.yes);

    setDatabaseConfig(dbName);
    await connectToDatabase(uri, dbName);
    await seedDemo({ industry: args.industry, tenantSlug: args.tenantSlug, dryRun: args.dryRun, deps });
}

const connectionString = process.env.DB_CONN_STRING?.trim() ?? "";
redactConsole(connectionString);

(async () => {
    try {
        if (!connectionString) readRequiredEnv("DB_CONN_STRING");
        await main(connectionString);
        await disconnectDatabase();
        process.exit(0);
    } catch (error) {
        console.error(`seed:demo failed: ${sanitizeError(error, connectionString)}`);
        await disconnectDatabase().catch(() => undefined);
        process.exit(1);
    }
})();
