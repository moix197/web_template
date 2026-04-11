/**
 * Test-only helpers for PayPal webhook fixture loading.
 *
 * Import as `@moix197/payments/testing` in test files.
 * NOT for production code — this file reads from disk and is
 * only useful inside Vitest.
 *
 * Fixtures live in `src/__tests__/paypal-fixtures/<name>.json`.
 * Each file is a verbatim copy of a real PayPal sandbox webhook
 * payload captured during a manual sandbox run.
 *
 * Returns `unknown` — callers must narrow at the call site.
 */

import { join, dirname } from "node:path";
import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadJsonFixture } from "@moix197/test-utils/io";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const FIXTURES_DIR = join(
    __dirname,
    "src",
    "__tests__",
    "paypal-fixtures",
);

/**
 * Load a PayPal webhook fixture by name.
 *
 * @param name  Fixture filename with or without `.json`
 *              (e.g. `"payment-capture-completed"`)
 * @returns The parsed JSON payload as `unknown`.
 */
export function loadPaypalFixture(name: string): unknown {
    return loadJsonFixture(FIXTURES_DIR, name);
}

/**
 * List all available PayPal fixture names (without `.json` extension).
 * Returns an empty array if the fixtures directory doesn't exist yet.
 */
export function listPaypalFixtures(): string[] {
    if (!existsSync(FIXTURES_DIR)) return [];

    return readdirSync(FIXTURES_DIR)
        .filter((f) => f.endsWith(".json"))
        .map((f) => f.replace(/\.json$/, ""));
}
