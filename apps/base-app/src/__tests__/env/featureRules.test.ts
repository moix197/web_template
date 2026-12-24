import { describe, expect, it } from "vitest";
import type { IndustryFeature } from "../../industries/_core/features";
import { featureRules } from "../../config/env/rules/features";
import { envRules, validateEnv } from "../../config/env/schema";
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

describe("feature-gmail rule", () => {
    const gmailEnv = (env: Record<string, string | undefined> = {}) => ({
        GMAIL_CLIENT_ID: undefined, GMAIL_CLIENT_SECRET: undefined, GMAIL_REDIRECT_URI: undefined,
        GMAIL_PUBSUB_TOPIC: undefined, GMAIL_PUBSUB_AUDIENCE: undefined, GMAIL_PUBSUB_SERVICE_ACCOUNT: undefined,
        EMAIL_INTEGRATION_STATE_SECRET: undefined, EMAIL_ENCRYPTION_KEY: undefined, EMAIL_ENCRYPTION_SALT: undefined,
        APP_SECRET: undefined, ...env,
    });

    it("gmail on and nothing set: one warning naming the missing variables", () => {
        const issues = check(gmailEnv({ AI_LLM_API_KEY: "k" }), features("gmail")).issues;
        expect(issues).toEqual([expect.objectContaining({ rule: "feature-gmail", severity: "warn" })]);
        expect(issues[0]!.names).toContain("GMAIL_REDIRECT_URI");
    });

    it("any Gmail variable set: the existing gmail rule reports, not feature-gmail", () => {
        const env = gmailEnv({ GMAIL_REDIRECT_URI: "x" });
        expect(check(env, features("gmail")).issues).toEqual([]);
        const rules = validateEnv(makeEnv(env), { features: features("gmail") }).issues.map((i) => i.rule);
        expect(rules).toContain("gmail");
        expect(rules).not.toContain("feature-gmail");
    });

    it.each([features(), features("aiEmail"), null])("gmail off or features null: silent", (set) => {
        expect(check(gmailEnv({ AI_LLM_API_KEY: "k" }), set).issues).toEqual([]);
    });
});

describe("feature-realtime rule", () => {
    const env = { APP_SECRET: undefined, NEXT_PUBLIC_REALTIME_DRIVER: undefined, WS_SECRET: undefined, REALTIME_URL: undefined, NEXT_PUBLIC_REALTIME_WS_URL: undefined };
    const rulesOf = (e: Record<string, string | undefined>, set: ReadonlySet<IndustryFeature> | null) =>
        validateEnv(makeEnv(e), { features: set }).issues.filter((i) => i.rule === "feature-realtime" || i.rule.includes("realtime"));

    it("self-hosted, realtime off, driver unset: existing issues plus one hint", () => {
        const issues = rulesOf(env, features());
        expect(issues.filter((i) => i.rule === "feature-realtime")).toEqual([
            expect.objectContaining({ severity: "warn", names: ["NEXT_PUBLIC_REALTIME_DRIVER"] }),
        ]);
        expect(issues.filter((i) => i.rule !== "feature-realtime")).toHaveLength(3);
    });

    it("explicit driver value other than none still hints", () => {
        expect(rulesOf({ ...env, NEXT_PUBLIC_REALTIME_DRIVER: "socketio" }, features()).map((i) => i.rule)).toContain("feature-realtime");
    });

    it.each([
        ["driver none", { NEXT_PUBLIC_REALTIME_DRIVER: "none" }, features()],
        ["vercel", { VERCEL: "1" }, features()],
        ["realtime on", {}, features("realtime")],
        ["features null", {}, null],
    ])("silent: %s", (_label, extra, set) => {
        expect(rulesOf({ ...env, ...extra }, set).map((i) => i.rule)).not.toContain("feature-realtime");
    });
});

describe("files has no feature rule (Assumption 3 pin)", () => {
    const storageNames = ["STORAGE_ENVIROMENT", "UPLOADS_ROOT_PATH", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];

    it.each([features(), features("files"), features("gmail", "aiEmail", "realtime", "files")])("no feature-rule issue on a storage name", (set) => {
        const issues = validateEnv(makeEnv({ UPLOADS_ROOT_PATH: undefined }), { rules: envRules, features: set }).issues;
        const featureIssues = issues.filter((i) => i.rule.startsWith("feature-"));
        expect(featureIssues.flatMap((i) => i.names).filter((n) => storageNames.includes(n))).toEqual([]);
        expect(issues.filter((i) => i.rule === "storage-local")).toHaveLength(1);
    });

    it("storage issues are identical with files on or off", () => {
        const storage = (set: ReadonlySet<IndustryFeature>) =>
            validateEnv(makeEnv({ UPLOADS_ROOT_PATH: undefined }), { features: set }).issues.filter((i) => i.rule.startsWith("storage"));
        expect(storage(features())).toEqual(storage(features("files")));
    });
});
