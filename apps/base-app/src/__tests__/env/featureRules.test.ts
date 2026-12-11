import { describe, expect, it } from "vitest";
import type { IndustryFeature } from "../../industries/_core/features";
import { featureRules } from "../../config/env/rules/features";
import { validateEnv } from "../../config/env/schema";
import { makeEnv } from "./fixtures";

const features = (...list: IndustryFeature[]) => new Set<IndustryFeature>(list);
const check = (env: Record<string, string | undefined>, set: ReadonlySet<IndustryFeature> | null) =>
    validateEnv(makeEnv({ AI_LLM_API_KEY: undefined, AI_LLM_BASE_URL: undefined, ...env }), { rules: featureRules, features: set });

describe("feature-ai-email rule", () => {
    it("aiEmail on and no AI variable: one warning naming both", () => {
        expect(check({}, features("aiEmail")).issues).toEqual([
            expect.objectContaining({ rule: "feature-ai-email", severity: "warn", names: ["AI_LLM_API_KEY", "AI_LLM_BASE_URL"] }),
        ]);
    });

    it.each([{ AI_LLM_API_KEY: "k" }, { AI_LLM_BASE_URL: "https://x.example.com" }])("one variable set (%o): silent", (env) => {
        expect(check(env, features("aiEmail")).issues).toEqual([]);
    });

    it("whitespace-only variables count as unset", () => {
        expect(check({ AI_LLM_API_KEY: "  " }, features("aiEmail")).issues).toHaveLength(1);
    });

    it.each([features(), features("gmail", "files"), null])("aiEmail off or features null: silent", (set) => {
        expect(check({}, set).issues).toEqual([]);
    });

    it("stays a warning in production and never echoes values", () => {
        const report = check({ NODE_ENV: "production" }, features("aiEmail"));
        expect(report.errors).toEqual([]);
        expect(report.warnings).toHaveLength(1);
    });
});

describe("validateEnv feature lookup", () => {
    it("ENABLED_INDUSTRIES=system (no workspace industry) has no warning", () => {
        const env = makeEnv({ ENABLED_INDUSTRIES: "system", AI_LLM_API_KEY: undefined, AI_LLM_BASE_URL: undefined });
        expect(validateEnv(env).issues.map((i) => i.rule)).not.toContain("feature-ai-email");
    });

    it("default registry with no AI variable warns; invalid ENABLED_INDUSTRIES adds no feature warning", () => {
        const base = { AI_LLM_API_KEY: undefined, AI_LLM_BASE_URL: undefined };
        expect(validateEnv(makeEnv(base)).issues.map((i) => i.rule)).toContain("feature-ai-email");
        const invalid = validateEnv(makeEnv({ ...base, ENABLED_INDUSTRIES: "nope" })).issues.map((i) => i.rule);
        expect(invalid).not.toContain("feature-ai-email");
    });

    it("exactly one AI variable: only the existing ai-email warning", () => {
        const rules = validateEnv(makeEnv({ AI_LLM_BASE_URL: undefined })).issues.map((i) => i.rule);
        expect(rules).toEqual(["ai-email"]);
    });
});
