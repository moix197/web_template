#!/usr/bin/env node
/**
 * Prints the same env report the app builds at startup and exits 1 when it has
 * errors, 0 otherwise. Names and reasons only, never values. An already-set
 * env var wins over `.env`. NODE_ENV=production decides which issues are errors.
 *
 *   npm run env:check
 */
import * as dotenv from "dotenv";
import * as path from "path";
dotenv.config({ path: path.resolve(__dirname, "../../../.env"), quiet: true });

import { formatEnvReport } from "../src/config/env/report";
import { startupEnvRules, validateEnv } from "../src/config/env/schema";

const report = validateEnv(process.env, { rules: startupEnvRules });
process.stdout.write(`${formatEnvReport(report)}\n`);
process.exit(report.errors.length > 0 ? 1 : 0);
