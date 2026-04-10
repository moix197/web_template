import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads and parses a JSON fixture file. Throws a clear error if the
 * file is missing or unparseable. Intentionally returns `unknown` —
 * consumers must narrow at the call site (cast, schema-validate, or
 * structurally check) so the test never silently relies on a typed
 * shape that has drifted from disk.
 *
 * `name` may include or omit the `.json` extension; both work.
 *
 * Provider-specific wrappers (e.g. a `loadProviderFixture` for an external
 * service's payload format) belong in each domain package's own
 * `testing.ts` subpath, not here. `test-utils` never knows about
 * providers.
 *
 * @param dir  Absolute directory containing the fixture (e.g.
 *             `path.join(__dirname, "fixtures")`).
 * @param name Filename (with or without `.json`).
 *
 * @example
 *   const raw = loadJsonFixture(
 *       path.join(__dirname, "fixtures"),
 *       "checkout.completed",
 *   );
 *   const event = raw as { id: string; type: string };
 */
export function loadJsonFixture(dir: string, name: string): unknown {
    const filename = name.endsWith(".json") ? name : `${name}.json`;
    const fullPath = join(dir, filename);

    if (!existsSync(fullPath)) {
        throw new Error(
            `loadJsonFixture: file not found at "${fullPath}". ` +
                `Pass an absolute directory (e.g. path.join(__dirname, "fixtures")) ` +
                `and confirm the file exists.`,
        );
    }

    const raw = readFileSync(fullPath, "utf-8");
    try {
        return JSON.parse(raw);
    } catch (err) {
        throw new Error(
            `loadJsonFixture: failed to parse "${fullPath}" as JSON: ${
                (err as Error).message
            }`,
        );
    }
}
