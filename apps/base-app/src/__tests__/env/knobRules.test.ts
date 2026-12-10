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

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
        const full = path.join(dir, entry);
        if (SKIP_DIRS.has(entry) || full.includes(path.join("config", "env"))) return [];
        if (statSync(full).isDirectory()) return sourceFiles(full);
        return /\.(ts|tsx|js|mjs)$/.test(entry) && !/\.test\./.test(entry) ? [full] : [];
    });
}

describe("knob table drift guard", () => {
    it("every knob name is read somewhere in apps/ or packages/", () => {
        const text = ["apps", "packages"]
            .flatMap((d) => sourceFiles(path.join(REPO_ROOT, d)))
            .map((f) => readFileSync(f, "utf8"))
            .join("\n");
        const unread = knobs.map((k) => k.name).filter((name) => !text.includes(name));
        expect(unread).toEqual([]);
    });
});
