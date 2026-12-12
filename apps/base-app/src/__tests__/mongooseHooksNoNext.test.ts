/**
 * Mongoose 9 removed the `next` callback from pre middleware: a handler must
 * return/throw instead. This static guard fails when any `.pre(...)` handler in
 * source still declares `next` as its first parameter.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const SKIPPED_DIRS = new Set(["node_modules", "dist", ".next", ".turbo"]);
const THIS_FILE = path.basename(import.meta.filename);

// `.pre(<hook name(s)>, [async] function (next` / `(next` / `next =>`
const HOOK_NAME = String.raw`(?:"[^"]*"|'[^']*'|\x60[^\x60]*\x60|\/(?:[^/\\\n]|\\.)+\/[a-z]*|\[[^\]]*\])`;
const NEXT_HANDLER = String.raw`(?:async\s+)?(?:function\s*\w*\s*\(\s*next\b|\(\s*next\b|next\s*=>)`;
const PRE_WITH_NEXT = new RegExp(
    String.raw`\.pre\s*(?:<[^()]*?>)?\s*\(\s*${HOOK_NAME}\s*,\s*${NEXT_HANDLER}`,
    "g",
);

/** Blanks comments but keeps newlines, so offsets still map to line numbers. */
function stripComments(source: string): string {
    const blank = (match: string) => match.replace(/[^\n]/g, " ");
    return source
        .replace(/\/\*[\s\S]*?\*\//g, blank)
        .replace(/(?<![:"'\x60])\/\/.*$/gm, blank);
}

function* walkSourceFiles(dir: string): Generator<string> {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIPPED_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* walkSourceFiles(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && entry.name !== THIS_FILE) {
            yield full;
        }
    }
}

function sourceRoots(): string[] {
    const roots: string[] = [];
    for (const group of ["apps", "packages"]) {
        const groupDir = path.join(REPO_ROOT, group);
        for (const name of fs.readdirSync(groupDir)) {
            const base = path.join(groupDir, name);
            const root = group === "apps" ? path.join(base, "src") : base;
            if (fs.existsSync(root)) roots.push(root);
        }
    }
    return roots;
}

function findHooksDeclaringNext(): string[] {
    const hits: string[] = [];
    for (const root of sourceRoots()) {
        for (const file of walkSourceFiles(root)) {
            const text = stripComments(fs.readFileSync(file, "utf8"));
            for (const match of text.matchAll(PRE_WITH_NEXT)) {
                const line = text.slice(0, match.index).split("\n").length;
                hits.push(`${path.relative(REPO_ROOT, file)}:${line}`);
            }
        }
    }
    return hits;
}

describe("mongoose pre hooks", () => {
    it("none declares a `next` callback", () => {
        expect(findHooksDeclaringNext()).toEqual([]);
    });

    it("detects single-line, multi-line and generic declarations", () => {
        const samples = [
            'S.pre("save", function (next) {});',
            'S.pre("validate", async function (next) {});',
            'S.pre<HydratedDocument<X>>("validate", async function (next) {});',
            "S.pre(\n  [\"updateOne\", \"findOneAndUpdate\"],\n  async function (next) {},\n);",
            'S.pre(/^find/, (next) => {});',
        ];
        for (const sample of samples) {
            expect(sample.match(PRE_WITH_NEXT), sample).not.toBeNull();
        }
        expect('S.pre("save", function () {});'.match(PRE_WITH_NEXT)).toBeNull();
        expect(
            stripComments('/* S.pre("save", function (next) {}) */').match(PRE_WITH_NEXT),
        ).toBeNull();
    });
});
