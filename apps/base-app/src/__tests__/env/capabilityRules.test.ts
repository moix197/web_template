import { describe, expect, it } from "vitest";
import { formatEnvReport } from "../../config/env/report";
import { validateEnv, type EnvMap } from "../../config/env/schema";
import { makeEnv } from "./fixtures";

const flagSets = [true, false].map((systemIdsRequired) => ({ systemIdsRequired, derivedSecretsAvailable: true }));
const found = (env: EnvMap, rule: string, flags = flagSets[0]) =>
    validateEnv(env, { flags }).issues.filter((i) => i.rule === rule);

// makeEnv now carries a complete Gmail block; these cases start from "no Gmail variable set".
const noGmail = {
    GMAIL_CLIENT_ID: undefined, GMAIL_CLIENT_SECRET: undefined, GMAIL_REDIRECT_URI: undefined,
    GMAIL_PUBSUB_TOPIC: undefined, GMAIL_PUBSUB_AUDIENCE: undefined, GMAIL_PUBSUB_SERVICE_ACCOUNT: undefined,
    EMAIL_INTEGRATION_STATE_SECRET: undefined, EMAIL_ENCRYPTION_KEY: undefined, EMAIL_ENCRYPTION_SALT: undefined,
};

describe("capabilities", () => {
    it("GOOGLE_CLIENT_ID alone warns for the secret", () => {
        const issues = found(makeEnv({ GOOGLE_CLIENT_ID: "id" }), "google-sign-in");
        expect(issues).toHaveLength(1);
        expect(issues[0]!.names).toEqual(["GOOGLE_CLIENT_SECRET"]);
        expect(issues[0]!.severity).toBe("warn");
    });

    it("AI_LLM_API_KEY without base URL warns, both set is fine", () => {
        expect(found(makeEnv({ AI_LLM_API_KEY: "k", AI_LLM_BASE_URL: undefined }), "ai-email")[0]!.names).toEqual(["AI_LLM_BASE_URL"]);
        expect(found(makeEnv({ AI_LLM_API_KEY: "k", AI_LLM_BASE_URL: "https://x" }), "ai-email")).toEqual([]);
    });

    it("GMAIL_CLIENT_ID alone lists the missing GMAIL_* variables, as a warning in production", () => {
        const issues = found(makeEnv({ ...noGmail, GMAIL_CLIENT_ID: "id" }), "gmail");
        expect(issues).toHaveLength(1);
        expect(issues[0]!.severity).toBe("warn");
        expect(issues[0]!.names).toEqual(expect.arrayContaining(["GMAIL_CLIENT_SECRET", "GMAIL_REDIRECT_URI", "GMAIL_PUBSUB_TOPIC"]));
        expect(issues[0]!.names).not.toContain("GMAIL_CLIENT_ID");
    });

    it("Gmail unused: no issue; fully configured: no issue", () => {
        expect(found(makeEnv(noGmail), "gmail")).toEqual([]);
        const full = makeEnv({
            GMAIL_CLIENT_ID: "a", GMAIL_CLIENT_SECRET: "b", GMAIL_REDIRECT_URI: "https://r",
            GMAIL_PUBSUB_TOPIC: "t", GMAIL_PUBSUB_AUDIENCE: "aud", GMAIL_PUBSUB_SERVICE_ACCOUNT: "sa",
        });
        expect(found(full, "gmail")).toEqual([]);
    });

    it("payment webhook URL: warns in production only when none of the three is set", () => {
        const none = makeEnv({ NEXT_PUBLIC_APP_URL: undefined });
        expect(found(none, "payment-webhook-url")).toHaveLength(1);
        expect(found({ ...none, WEBHOOK_BASE_URL: "https://hooks.example.com", NEXTAUTH_URL: undefined }, "payment-webhook-url")).toEqual([]);
        expect(found({ ...none, NODE_ENV: "development" }, "payment-webhook-url")).toEqual([]);
    });
});

describe("url origins", () => {
    it("different origins warn naming both", () => {
        const issues = found(makeEnv({ NEXT_PUBLIC_APP_URL: "https://a.com", NEXTAUTH_URL: "https://b.com" }), "url-origins");
        expect(issues).toHaveLength(1);
        expect(issues[0]!.names).toEqual(expect.arrayContaining(["NEXT_PUBLIC_APP_URL", "NEXTAUTH_URL"]));
    });

    it("same origin, different path: none", () => {
        const env = makeEnv({ NEXT_PUBLIC_APP_URL: "https://a.com/x", NEXTAUTH_URL: "https://a.com/y" });
        expect(found(env, "url-origins")).toEqual([]);
    });

    it("unparseable value warns by name without leaking the string", () => {
        const env = makeEnv({ NEXTAUTH_URL: "not a url" });
        const issues = found(env, "url-origins");
        expect(issues[0]!.names).toEqual(["NEXTAUTH_URL"]);
        expect(formatEnvReport(validateEnv(env))).not.toContain("not a url");
    });
});

describe.each(flagSets)("system ids (systemIdsRequired=$systemIdsRequired)", (flags) => {
    it("malformed tenant id is an error in production, a warning otherwise", () => {
        expect(found(makeEnv({ SYSTEM_TENANT_ID: "abc" }), "system-ids", flags)[0]!.severity).toBe("error");
        expect(found(makeEnv({ SYSTEM_TENANT_ID: "abc", NODE_ENV: "development" }), "system-ids", flags)[0]!.severity).toBe("warn");
    });

    it("malformed plan id is an error in production", () => {
        const errors = found(makeEnv({ SYSTEM_DEFAULT_PLAN_ID: "zz" }), "system-ids", flags).filter((i) => i.severity === "error");
        expect(errors.map((i) => i.names[0])).toEqual(["SYSTEM_DEFAULT_PLAN_ID"]);
    });

    it("unset: warn only when required", () => {
        expect(found(makeEnv(), "system-ids", flags)).toHaveLength(flags.systemIdsRequired ? 2 : 0);
        expect(found(makeEnv(), "system-ids", flags).every((i) => i.severity === "warn")).toBe(true);
    });

    it("24-hex: none", () => {
        const env = makeEnv({ SYSTEM_TENANT_ID: "0123456789abcdef01234567", SYSTEM_DEFAULT_PLAN_ID: "0123456789ABCDEF01234567" });
        expect(found(env, "system-ids", flags)).toEqual([]);
    });
});
