import { afterEach, describe, expect, it, vi } from "vitest";
import { runEnvCheck } from "../../config/env/report";
import { envRules, startupEnvRules, validateEnv } from "../../config/env/schema";
import { buildProductEnvRules } from "../../config/env/rules/product";
import { makeEnv } from "./fixtures";

vi.mock("@moix197/product/server", () => ({
    serverSettings: { envRules: [{ name: "ACME_KEY", required: true, message: "needed to reach Acme" }] },
}));

afterEach(() => vi.restoreAllMocks());

describe("buildProductEnvRules", () => {
    const rules = buildProductEnvRules([
        { name: "ACME_KEY", required: true, pattern: /^acme-/g, message: "starts with acme-" },
        { name: "ACME_MODE", pattern: /^(on|off)$/, message: "on or off" },
    ]);
    const names = (env: Record<string, string | undefined>) => validateEnv(makeEnv(env), { rules }).issues.map((issue) => issue.names[0]);

    it("reports a missing required variable and a wrong value, and accepts the rest", () => {
        expect(names({})).toEqual(["ACME_KEY"]);
        expect(names({ ACME_KEY: "x", ACME_MODE: "maybe" })).toEqual(["ACME_KEY", "ACME_MODE"]);
        expect(names({ ACME_KEY: "acme-1", ACME_MODE: "on" })).toEqual([]);
        expect(names({ ACME_KEY: "acme-1" })).toEqual([]);
    });

    it("is an error in production and a warning elsewhere, and never shows the value", () => {
        const report = validateEnv(makeEnv({ ACME_KEY: "secret-value" }), { rules });
        expect(report.errors).toHaveLength(1);
        expect(JSON.stringify(report)).not.toContain("secret-value");
        expect(validateEnv(makeEnv({ NODE_ENV: "development" }), { rules }).errors).toEqual([]);
    });
});

describe("startup", () => {
    it("keeps every core rule and adds the product's last", () => {
        expect(startupEnvRules.slice(0, envRules.length)).toEqual(envRules);
        expect(startupEnvRules.slice(envRules.length).map((rule) => rule.id)).toEqual(["product-ACME_KEY"]);
    });

    it("stops in production when a product variable is missing, and still when a core one is", () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(() => runEnvCheck(makeEnv())).toThrow("[env] 1 error(s): ACME_KEY");
        expect(() => runEnvCheck(makeEnv({ ACME_KEY: "x", DB_NAME: undefined }))).toThrow("[env] 1 error(s): DB_NAME");
        expect(() => runEnvCheck(makeEnv({ ACME_KEY: "x" }))).not.toThrow();
    });
});
