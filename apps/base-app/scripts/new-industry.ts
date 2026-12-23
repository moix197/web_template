#!/usr/bin/env node
/**
 * `npm run new:industry -- <key> --label "Client Name" [--no-snapshot]`
 *
 * Creates `src/industries/<key>/` (2 example categories, standard roles,
 * internal POC profile, demo seed), registers it in `src/industries/registry.ts`
 * and refreshes the RBAC read-matrix snapshot. Refuses, writing nothing, when
 * the key is invalid or taken, the folder exists or a registry marker is missing.
 */
import * as path from "node:path";
import { scaffoldIndustry, SnapshotStepError } from "./lib/scaffoldIndustry";

const USAGE = 'Usage: npm run new:industry -- <key> --label "Client Name" [--no-snapshot]';

interface ParsedArgs {
    key: string;
    label: string;
    updateSnapshots: boolean;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
    const positional: string[] = [];
    let label: string | undefined;
    let updateSnapshots = true;
    const args = argv.values();
    for (const arg of args) {
        if (arg === "--label") label = args.next().value;
        else if (arg === "--no-snapshot") updateSnapshots = false;
        else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}. ${USAGE}`);
        else positional.push(arg);
    }
    const [key] = positional;
    if (key === undefined || positional.length !== 1 || label === undefined) throw new Error(USAGE);
    return { key, label, updateSnapshots };
}

function main(): void {
    const appDir = path.resolve(__dirname, "..");
    const { key, label, updateSnapshots } = parseArgs(process.argv.slice(2));
    const result = scaffoldIndustry({
        key,
        label,
        updateSnapshots,
        appDir,
        industriesDir: path.join(appDir, "src/industries"),
        registryFile: path.join(appDir, "src/industries/registry.ts"),
    });
    console.log(`Created industry "${key}":`);
    for (const file of result.createdFiles) console.log(`  + ${path.relative(appDir, file)}`);
    console.log(`  ~ ${path.relative(appDir, result.registryFile)} (registered)`);
    if (result.snapshot.ran) console.log(`RBAC snapshot updated:\n${result.snapshot.diffStat || "  (no change)"}`);
    else console.log("RBAC snapshot NOT updated (--no-snapshot): run the rbacReadMatrix test with -u before committing.");
}

try {
    main();
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(error instanceof SnapshotStepError ? 2 : 1);
}
