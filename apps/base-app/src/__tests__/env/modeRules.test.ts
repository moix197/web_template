import { describe, expect, it } from "vitest";
import { validateEnv, type EnvMap } from "../../config/env/schema";
import { makeEnv, readmeProdEnv } from "./fixtures";

const ruleIssues = (env: EnvMap, rule: string, derivedSecretsAvailable = true) =>
    validateEnv(env, { flags: { systemIdsRequired: false, derivedSecretsAvailable } }).issues.filter((i) => i.rule === rule);

describe("self-hosted queue", () => {
    it("warns for missing Redis and workers when the driver is not inline", () => {
        const env = makeEnv({ REDIS_HOST: undefined, ENABLE_QUEUE_WORKERS: undefined });
        expect(ruleIssues(env, "queue-redis")).toHaveLength(1);
        expect(ruleIssues(env, "queue-workers")).toHaveLength(1);
    });

    it("REDIS_URL satisfies the Redis rule", () => {
        expect(ruleIssues(makeEnv({ REDIS_HOST: undefined, REDIS_URL: "redis://r" }), "queue-redis")).toEqual([]);
    });

    it("silent with the inline driver", () => {
        const env = makeEnv({ QUEUE_DRIVER: "inline", REDIS_HOST: undefined, ENABLE_QUEUE_WORKERS: undefined });
        expect(validateEnv(env).issues).toEqual([]);
    });

    it("silent on Vercel", () => {
        expect(ruleIssues(makeEnv({ VERCEL: "1", REDIS_HOST: undefined }), "queue-redis")).toEqual([]);
    });
});

describe("self-hosted realtime", () => {
    const realtime = (overrides: Record<string, string | undefined> = {}) =>
        makeEnv({
            NEXT_PUBLIC_REALTIME_DRIVER: undefined,
            REALTIME_URL: "http://rt:4000",
            NEXT_PUBLIC_REALTIME_WS_URL: "ws://rt:4000",
            ...overrides,
        });

    it("WS_SECRET unset is fine when derivable from APP_SECRET", () => {
        expect(ruleIssues(realtime(), "realtime-ws-secret", true)).toEqual([]);
    });

    it("WS_SECRET unset warns when derivation is unavailable", () => {
        const found = ruleIssues(realtime(), "realtime-ws-secret", false);
        expect(found).toHaveLength(1);
        expect(found[0]!.names).toContain("WS_SECRET");
    });

    it("WS_SECRET: 31 chars warns, 32 does not", () => {
        expect(ruleIssues(realtime({ WS_SECRET: "a".repeat(31) }), "realtime-ws-secret")).toHaveLength(1);
        expect(ruleIssues(realtime({ WS_SECRET: "a".repeat(32) }), "realtime-ws-secret")).toEqual([]);
    });

    it("driver none: no realtime issues", () => {
        const env = makeEnv({ NEXT_PUBLIC_REALTIME_DRIVER: "none", WS_SECRET: "short" });
        expect(validateEnv(env).issues).toEqual([]);
    });

    it("missing URLs warn once each", () => {
        const found = ruleIssues(makeEnv({ NEXT_PUBLIC_REALTIME_DRIVER: undefined }), "realtime-url");
        expect(found.flatMap((i) => i.names).sort()).toEqual(["NEXT_PUBLIC_REALTIME_WS_URL", "REALTIME_URL"]);
    });
});

describe("default realtime path (no driver set, as the baseline fixture hides it)", () => {
    it("empty env in production warns for the whole realtime set", () => {
        const rules = validateEnv({ NODE_ENV: "production" }).issues.map((i) => i.rule);
        expect(rules).toEqual(expect.arrayContaining(["realtime-ws-secret", "realtime-url"]));
    });

    it("driver set to something other than none behaves like unset", () => {
        const env = makeEnv({ NEXT_PUBLIC_REALTIME_DRIVER: "socketio" });
        expect(ruleIssues(env, "realtime-url")).toHaveLength(2);
    });
});

describe("storage", () => {
    it("supabase with only the URL warns for the service key only", () => {
        const found = ruleIssues(makeEnv({ STORAGE_ENVIROMENT: "supabase", NEXT_PUBLIC_SUPABASE_URL: "https://x" }), "storage-supabase");
        expect(found.flatMap((i) => i.names)).toEqual(["SUPABASE_SERVICE_ROLE_KEY"]);
    });

    it("supabase without UPLOADS_ROOT_PATH warns for it; explicit value silences", () => {
        const base = { STORAGE_ENVIROMENT: "supabase", NEXT_PUBLIC_SUPABASE_URL: "https://x", SUPABASE_SERVICE_ROLE_KEY: "k" };
        const missing = ruleIssues(makeEnv({ ...base, UPLOADS_ROOT_PATH: undefined }), "storage-supabase");
        expect(missing.flatMap((i) => i.names)).toEqual(["UPLOADS_ROOT_PATH"]);
        expect(missing.every((i) => i.severity === "warn")).toBe(true);
        expect(ruleIssues(makeEnv({ ...base, UPLOADS_ROOT_PATH: "uploads" }), "storage-supabase")).toEqual([]);
    });

    it("storage unset: no Supabase issue; UPLOADS_ROOT_PATH warns when unset", () => {
        const env = makeEnv({ UPLOADS_ROOT_PATH: undefined });
        expect(ruleIssues(env, "storage-supabase")).toEqual([]);
        expect(ruleIssues(env, "storage-local")).toHaveLength(1);
    });

    it("all mode rules are warnings in production", () => {
        const report = validateEnv({ NODE_ENV: "production" });
        const modeRuleIds = ["queue-redis", "queue-workers", "realtime-ws-secret", "realtime-url", "storage-local"];
        const found = report.issues.filter((i) => modeRuleIds.includes(i.rule));
        expect(found.length).toBeGreaterThan(0);
        expect(found.every((i) => i.severity === "warn")).toBe(true);
    });
});

describe("readmeProdEnv", () => {
    it("still has 0 errors", () => {
        expect(validateEnv(readmeProdEnv).errors).toEqual([]);
    });
});
