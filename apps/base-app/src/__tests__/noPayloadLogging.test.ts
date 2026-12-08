import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Regression: /api/create logged the whole request body (`console.log("body", body)`)
// and /api/upload the stored file record (uploader name/email). Route logs carry
// ids and counts, never whole request payloads or user records.

const API_DIR = join(__dirname, "..", "app", "api");
const WHOLE_PAYLOAD_LOG = /console\.\w+\([^)]*,\s*(body|rawBody|payload|req\.body|ctx\.body|uploadedFile)\s*\)/;

function listSourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return listSourceFiles(path);
        return /\.tsx?$/.test(name) ? [path] : [];
    });
}

describe("API routes do not log whole request payloads", () => {
    it("has no console call that logs a body / payload / uploaded record", () => {
        const offenders = listSourceFiles(API_DIR).flatMap((file) =>
            readFileSync(file, "utf8")
                .split(/\r?\n/)
                .map((line, i) => ({ line, at: `${relative(API_DIR, file)}:${i + 1}` }))
                .filter(({ line }) => WHOLE_PAYLOAD_LOG.test(line))
                .map(({ at }) => at),
        );
        expect(offenders).toEqual([]);
    });
});
