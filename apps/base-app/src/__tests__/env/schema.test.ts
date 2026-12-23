import { describe, expect, it, vi } from "vitest";
import { validateEnv, defineEnvRule, envRules, type EnvMap } from "../../config/env/schema";
import { formatEnvReport, runEnvCheck } from "../../config/env/report";
import { makeEnv, readmeProdEnv } from "./fixtures";

// Rule order: core, modes, capabilities. payment-webhook-url is production-only.
const PROD_EMPTY_WARNINGS = [
    "email-from", "auth-url", "payment-encryption-pair",
    "queue-redis", "queue-workers", "realtime-ws-secret", "realtime-url", "realtime-url", "storage-local",
    "payment-webhook-url", "feature-ai-email", "feature-gmail",
];

const names = (issues: readonly { names: readonly string[] }[]) => issues.flatMap((i) => i.names);

describe("validateEnv", () => {
    it("baseline produces no issues", () => {
        expect(validateEnv(makeEnv()).issues).toEqual([]);
    });

    it("{} in production yields exactly 4 errors in one report plus warnings", () => {
        const report = validateEnv({ NODE_ENV: "production" });
        expect(report.errors.map((e) => e.rule).sort()).toEqual(
            ["db-conn-string", "db-name", "mail-transport", "session-secret"]
        );
        expect(report.warnings.map((w) => w.rule)).toEqual(PROD_EMPTY_WARNINGS);
        expect(formatEnvReport(report).split("\n")[0]).toBe("[env] 4 error(s), 12 warning(s)");
    });

    it("{} outside production yields the same issues, all warn, and runEnvCheck does not throw", () => {
        const report = validateEnv({ NODE_ENV: "development" });
        expect(report.errors).toEqual([]);
        expect(report.warnings.map((w) => w.rule)).toEqual(
            ["db-conn-string", "db-name", "session-secret", "mail-transport", ...PROD_EMPTY_WARNINGS.filter((r) => r !== "payment-webhook-url")]
        );
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        expect(() => runEnvCheck({ NODE_ENV: "development" })).not.toThrow();
        warn.mockRestore();
    });

    it("README production env has 0 errors and strict does not throw", () => {
        expect(validateEnv(readmeProdEnv).errors).toEqual([]);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        expect(() => runEnvCheck(readmeProdEnv)).not.toThrow();
        warn.mockRestore();
    });

    describe("mail transport", () => {
        const base = makeEnv({ SMTP_URL: undefined });

        it("SMTP_URL alone is enough", () => {
            expect(validateEnv(makeEnv()).issues).toEqual([]);
        });

        it("SES triple alone is an error-free setup; missing EMAIL_FROM only warns", () => {
            const report = validateEnv(makeEnv({
                SMTP_URL: undefined, EMAIL_FROM: undefined,
                AWS_SES_ACCESS_KEY_ID: "a", AWS_SES_SECRET_ACCESS_KEY: "b", AWS_SES_REGION: "us-east-1",
            }));
            expect(report.errors).toEqual([]);
            expect(names(report.warnings)).toEqual(["EMAIL_FROM"]);
        });

        it("neither transport nor Google is an error", () => {
            expect(validateEnv(base).errors.map((e) => e.rule)).toEqual(["mail-transport"]);
        });

        it("neither transport but Google sign-in is only a warning", () => {
            const report = validateEnv(makeEnv({ SMTP_URL: undefined, GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }));
            expect(report.errors).toEqual([]);
            expect(report.warnings.map((w) => w.rule)).toEqual(["mail-transport"]);
        });

        it("SES missing the region is an error without Google", () => {
            const report = validateEnv(makeEnv({
                SMTP_URL: undefined, AWS_SES_ACCESS_KEY_ID: "a", AWS_SES_SECRET_ACCESS_KEY: "b",
            }));
            expect(report.errors.map((e) => e.rule)).toEqual(["mail-transport"]);
        });
    });

    describe("secrets", () => {
        const onlyAppSecret = makeEnv({ NEXTAUTH_SECRET: undefined, AUTH_SECRET: undefined });

        it("APP_SECRET alone satisfies the session group when derivation is available", () => {
            const report = validateEnv(onlyAppSecret, { flags: { systemIdsRequired: false, derivedSecretsAvailable: true } });
            expect(report.errors).toEqual([]);
        });

        it("APP_SECRET alone is an error on the session group when derivation is unavailable", () => {
            const report = validateEnv(onlyAppSecret, { flags: { systemIdsRequired: false, derivedSecretsAvailable: false } });
            expect(report.errors.map((e) => e.rule)).toEqual(["session-secret"]);
        });

        it("an unusable APP_SECRET does not count", () => {
            const report = validateEnv(makeEnv({ AUTH_SECRET: undefined, APP_SECRET: "short" }));
            expect(report.errors.map((e) => e.rule)).toEqual(["session-secret"]);
        });

        it.each([true, false])("NEXTAUTH_SECRET without APP_SECRET is fine (derivedSecretsAvailable=%s)", (derivedSecretsAvailable) => {
            const report = validateEnv(
                makeEnv({ APP_SECRET: undefined, NEXTAUTH_SECRET: "a-long-enough-secret-value", PAYMENT_ENCRYPTION_KEY: "k", PAYMENT_ENCRYPTION_SALT: "s" }),
                { flags: { systemIdsRequired: false, derivedSecretsAvailable } }
            );
            expect(report.issues).toEqual([]);
        });

        it("an explicit secret shorter than 16 chars warns", () => {
            const report = validateEnv(makeEnv({ AUTH_SECRET: "short" }));
            expect(report.errors).toEqual([]);
            expect(report.warnings.map((w) => w.names[0])).toEqual(["AUTH_SECRET"]);
        });
    });

    describe("payment encryption pair", () => {
        const flagsOn = { systemIdsRequired: false, derivedSecretsAvailable: true };
        const flagsOff = { systemIdsRequired: false, derivedSecretsAvailable: false };
        const warns = (env: EnvMap, flags = flagsOn) =>
            validateEnv(env, { flags }).warnings.filter((w) => w.rule === "payment-encryption-pair");

        it("both set: none", () => {
            expect(warns(makeEnv({ PAYMENT_ENCRYPTION_KEY: "k", PAYMENT_ENCRYPTION_SALT: "s" }))).toEqual([]);
        });

        it("both unset with usable APP_SECRET and derivation: none", () => {
            expect(warns(makeEnv())).toEqual([]);
        });

        it("both unset with derivation unavailable: warn", () => {
            expect(warns(makeEnv(), flagsOff)).toHaveLength(1);
        });

        it("both unset without a usable APP_SECRET: warn", () => {
            expect(warns(makeEnv({ APP_SECRET: undefined, NEXTAUTH_SECRET: "a-long-enough-secret-value" }))).toHaveLength(1);
        });

        it.each([
            [{ PAYMENT_ENCRYPTION_KEY: "k" }],
            [{ PAYMENT_ENCRYPTION_SALT: "s" }],
        ])("half-set pair %o warns under any flag value and with APP_SECRET", (half) => {
            for (const flags of [flagsOn, flagsOff]) {
                const found = warns(makeEnv(half), flags);
                expect(found).toHaveLength(1);
                expect(found[0]!.message).toContain("half-set key/salt pair: encryption will fail");
            }
        });
    });

    it("blank DB_NAME and a non-mongo DB_CONN_STRING are errors", () => {
        expect(validateEnv(makeEnv({ DB_NAME: "   " })).errors.map((e) => e.rule)).toEqual(["db-name"]);
        expect(validateEnv(makeEnv({ DB_CONN_STRING: "http://x" })).errors.map((e) => e.rule)).toEqual(["db-conn-string"]);
    });

    describe("vercel mode", () => {
        const vercel = (overrides: Record<string, string | undefined> = {}) =>
            makeEnv({
                VERCEL: "1", QUEUE_DRIVER: "inline", NEXT_PUBLIC_REALTIME_DRIVER: "none",
                STORAGE_ENVIROMENT: "supabase", CRON_SECRET: "cron",
                NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service",
                ...overrides,
            });

        it("fully configured: no issues", () => {
            expect(validateEnv(vercel()).issues).toEqual([]);
        });

        it("QUEUE_DRIVER unset only warns", () => {
            const report = validateEnv(vercel({ QUEUE_DRIVER: undefined }));
            expect(report.errors).toEqual([]);
            expect(names(report.warnings)).toEqual(["QUEUE_DRIVER"]);
        });

        it("CRON_SECRET is own-var only even with a derivable APP_SECRET", () => {
            const report = validateEnv(vercel({ CRON_SECRET: undefined }));
            expect(report.errors).toEqual([]);
            expect(report.warnings).toHaveLength(1);
            expect(report.warnings[0]!.message).toContain("scheduled jobs will not run");
        });
    });

    it("never leaks values into the report", () => {
        const secret = "s3cr3t-value-123";
        const text = formatEnvReport(validateEnv(makeEnv({ AUTH_SECRET: secret, DB_NAME: undefined })));
        expect(text).not.toContain(secret);
    });

    it("accepts an extension rule without changing existing ones", () => {
        const extra = defineEnvRule({
            id: "throwaway",
            check: () => [{ rule: "throwaway", severity: "warn", names: ["X"], message: "x" }],
        });
        const report = validateEnv(makeEnv(), { rules: [...envRules, extra] });
        expect(report.issues.map((i) => i.rule)).toEqual(["throwaway"]);
    });
});
