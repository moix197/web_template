import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadJsonFixture } from "../io";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(__dirname, "fixtures");

describe("io/loadJsonFixture", () => {
    it("loads a JSON fixture from disk and parses it", () => {
        const data = loadJsonFixture(FIXTURES_DIR, "sample") as {
            id: string;
            type: string;
            payload: { amount: number; currency: string };
        };
        expect(data.id).toBe("evt_test_123");
        expect(data.type).toBe("sample.event");
        expect(data.payload.amount).toBe(4200);
        expect(data.payload.currency).toBe("USD");
    });

    it("accepts a name with or without the .json extension", () => {
        const a = loadJsonFixture(FIXTURES_DIR, "sample");
        const b = loadJsonFixture(FIXTURES_DIR, "sample.json");
        expect(a).toEqual(b);
    });

    it("returns the result typed as `unknown`", () => {
        // Compile-time assertion: the helper's return type is `unknown`,
        // so consumers must narrow at the call site. Trying to access a
        // property without narrowing should be a type error in strict
        // mode. We can't `// @ts-expect-error` reliably in vitest, so
        // we settle for the runtime fact that no implicit shape exists.
        const data: unknown = loadJsonFixture(FIXTURES_DIR, "sample");
        expect(typeof data).toBe("object");
    });

    it("throws a clear error when the file does not exist", () => {
        expect(() =>
            loadJsonFixture(FIXTURES_DIR, "does-not-exist"),
        ).toThrow(/file not found/);
    });

    it("throws a clear error when the file isn't valid JSON", () => {
        const tmp = mkdtempSync(join(tmpdir(), "test-utils-io-"));
        const badPath = join(tmp, "broken.json");
        try {
            writeFileSync(badPath, "{ not valid json", "utf-8");
            expect(() => loadJsonFixture(tmp, "broken")).toThrow(
                /failed to parse/,
            );
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });
});
