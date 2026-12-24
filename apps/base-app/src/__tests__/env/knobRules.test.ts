import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { knobs } from "../../config/env/rules/knobs";
import { validateEnv } from "../../config/env/schema";
import { makeEnv } from "./fixtures";

const knobIssues = (overrides: Record<string, string | undefined>) =>
    validateEnv(makeEnv(overrides)).issues.filter((i) => i.rule === "knob");

describe("knob rule", () => {
    it.each([
        ["QUEUE_MAX_RETRIES", "abc", 1],
        ["QUEUE_MAX_RETRIES", undefined, 0],
        ["QUEUE_MAX_RETRIES", "0", 0],
        ["QUEUE_MAX_RETRIES", "-1", 1],
        ["QUEUE_MAX_RETRIES", "", 0],
        ["RATE_LIMIT_ENABLED", "maybe", 1],
        ["RATE_LIMIT_ENABLED", "false", 0],
        ["QUEUE_DRIVER", "bogus", 1],
        ["QUEUE_DRIVER", "inline", 0],
        ["QUEUE_SUBSCRIPTION_CRON", "*/15 * * * *", 0],
        ["QUEUE_SUBSCRIPTION_CRON", "every day", 1],
        ["REDIS_PORT", "70000", 1],
        ["AI_CONFIDENCE_THRESHOLD", "0.6", 0],
        ["AI_CONFIDENCE_THRESHOLD", "high", 1],
        ["TRIAL_WARNING_INTERVALS", "7, 3,1", 0],
        ["TRIAL_WARNING_INTERVALS", "7,x", 1],
    ])("%s=%s -> %i issue(s)", (name, value, count) => {
        expect(knobIssues({ [name]: value })).toHaveLength(count);
    });

    it("a malformed knob is a warning naming the variable, even in production, and never leaks the value", () => {
        const report = validateEnv(makeEnv({ QUEUE_MAX_RETRIES: "abc-secret-value" }));
        expect(report.errors).toEqual([]);
        expect(report.warnings).toEqual([
            expect.objectContaining({ rule: "knob", severity: "warn", names: ["QUEUE_MAX_RETRIES"] }),
        ]);
        expect(JSON.stringify(report)).not.toContain("abc-secret-value");
    });

    it("reports every malformed knob in one pass", () => {
        const found = knobIssues({ QUEUE_MAX_RETRIES: "abc", LOG_LEVEL: "loud", PORT: "99999" });
        expect(found.flatMap((i) => i.names)).toEqual(["QUEUE_MAX_RETRIES", "LOG_LEVEL", "PORT"]);
    });

    it("has unique names", () => {
        expect(new Set(knobs.map((k) => k.name)).size).toBe(knobs.length);
    });
});

const REPO_ROOT = path.resolve(__dirname, "../../../../..");
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "__tests__", ".turbo", ".git"]);
// Lists env names as documentation, not reads.
const DOC_ONLY_FILES = [path.join("mcp-server", "src", "resources", "envResources.ts")];

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
        const full = path.join(dir, entry);
        if (SKIP_DIRS.has(entry) || full.includes(path.join("config", "env"))) return [];
        if (DOC_ONLY_FILES.some((doc) => full.endsWith(doc))) return [];
        if (statSync(full).isDirectory()) return sourceFiles(full);
        return /\.(ts|tsx|js|mjs)$/.test(entry) && !/\.test\./.test(entry) ? [full] : [];
    });
}

function stripComments(code: string): string {
    return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/** `env.NAME`, `env["NAME"]` or a quoted name passed to a reader: `readPositiveIntEnv("NAME", ...)`, or a scheduled job's `scheduleEnvVar: "NAME"`. */
function isRead(code: string, name: string): boolean {
    return new RegExp(`(?:\\benv\\.|\\[\\s*["'\`]|\\(\\s*["'\`]|\\b(?:schedule|enabled)EnvVar:\\s*["'\`])${name}\\b`).test(code);
}

describe("knob table drift guard", () => {
    const code = ["apps", "packages"]
        .flatMap((d) => sourceFiles(path.join(REPO_ROOT, d)))
        .map((f) => stripComments(readFileSync(f, "utf8")))
        .join("\n");

    it("every knob name is read somewhere in apps/ or packages/", () => {
        expect(knobs.map((k) => k.name).filter((name) => !isRead(code, name))).toEqual([]);
    });

    it("a name that is not read fails the guard", () => {
        expect(isRead(code, "QUEUE_FAKE_KNOB_NOT_READ")).toBe(false);
    });

    it("comments and bare substrings do not count as reads", () => {
        expect(isRead("// process.env.QUEUE_MAX_RETRIES", "QUEUE_MAX_RETRIES")).toBe(true);
        expect(isRead(stripComments("// process.env.QUEUE_MAX_RETRIES"), "QUEUE_MAX_RETRIES")).toBe(false);
        expect(isRead("const MY_PORT = 1; process.env.PORT_X", "PORT")).toBe(false);
        expect(isRead('x.PORT = 1; "PORT_FOO"', "PORT")).toBe(false);
        expect(isRead("process.env.PORT || 3000", "PORT")).toBe(true);
        expect(isRead('readPositiveIntEnv("DB_X", 1)', "DB_X")).toBe(true);
        expect(isRead('enabledEnvVar: "ENABLE_X",', "ENABLE_X")).toBe(true);
    });
});
