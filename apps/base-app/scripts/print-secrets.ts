#!/usr/bin/env node
/**
 * Prints the internal secrets derived from APP_SECRET (explicit ones are
 * never printed). Guarded: requires --i-understand-this-prints-secrets, and
 * --force when stdout is not a terminal. Writes only to stdout/stderr, never
 * through console or the app logger. Not reachable over HTTP.
 *
 *   npm run secrets:print -- --i-understand-this-prints-secrets
 */

// Load environment variables FIRST (an already-set env var wins over .env)
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { describeSecretSources } from "@moix197/helpers/src/server/appSecrets";
import { checkPrintSecretsGuards, formatSecretsReport } from "../src/lib/printSecrets";

const guard = checkPrintSecretsGuards({
    argv: process.argv.slice(2),
    isTTY: process.stdout.isTTY === true,
    appSecret: process.env.APP_SECRET,
});

if (!guard.ok) {
    process.stderr.write(`[secrets:print] ${guard.message}\n`);
    process.exit(guard.exitCode);
}

process.stderr.write("[secrets:print] WARNING: these are live secrets. Do not paste into tickets, chats or logs.\n");
process.stdout.write(`${formatSecretsReport(describeSecretSources()).join("\n")}\n`);
