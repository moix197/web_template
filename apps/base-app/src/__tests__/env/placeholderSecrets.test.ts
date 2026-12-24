import { describe, it, expect } from "vitest";
import { validateEnv } from "../../config/env/schema";
import { makeEnv, readmeProdEnv } from "./fixtures";

// Regression: the example secrets printed in the docs started fine in
// production, where anyone who knows a user id could forge that session.

const errorsFor = (env: Parameters<typeof validateEnv>[0]) =>
    validateEnv(env).errors.filter((e) => e.rule === "placeholder-secret");

describe("placeholder secrets", () => {
    it.each([
        ["NEXTAUTH_SECRET", "your_nextauth_secret"],
        ["AUTH_SECRET", "your-super-secret-nextauth-key-min-32-chars"],
        ["PAYMENT_ENCRYPTION_KEY", "your-256-bit-encryption-key"],
        ["PAYMENT_ENCRYPTION_KEY", "your-256-bit-key"],
        ["PAYMENT_ENCRYPTION_SALT", "your-encryption-salt"],
        ["APP_SECRET", "<openssl rand -hex 32>"],
        ["APP_SECRET", "<openssl rand -hex 32>   # derives the session secret"],
        // The test vector of the suite and of plans/completed/app-secret.md.
        ["APP_SECRET", "0123456789abcdef0123456789abcdef"],
        ["APP_SECRET", "0123456789ABCDEF".repeat(4)],
        ["WS_SECRET", "please-change-me-0123456789-abcdefgh"],
        ["CRON_SECRET", " CHANGEME "],
        ["HEALTH_SECRET", "replace-with-a-random-value"],
        ["EMAIL_INTEGRATION_STATE_SECRET", "<random 32+ byte secret>"],
    ])("%s=%s is a production error that never prints the value", (name, value) => {
        const [error, ...rest] = errorsFor(makeEnv({ [name]: value }));
        expect(rest).toEqual([]);
        expect(error!.names).toEqual([name]);
        expect(error!.message).not.toContain(value.trim());
    });

    it("only warns outside production", () => {
        const report = validateEnv(makeEnv({ NODE_ENV: "development", NEXTAUTH_SECRET: "your_nextauth_secret" }));
        expect(report.errors).toEqual([]);
        expect(report.warnings.map((w) => w.rule)).toContain("placeholder-secret");
    });

    it("accepts real values and unset secrets", () => {
        expect(errorsFor(makeEnv())).toEqual([]);
        expect(errorsFor(readmeProdEnv)).toEqual([]);
        expect(errorsFor(makeEnv({ NEXTAUTH_SECRET: "9f2c4be07d5a41c8b3e6f1d2a7c09584" }))).toEqual([]);
        expect(errorsFor(makeEnv({ AUTH_SECRET: "K7gNU3sdo+OL0wNhqoVWhr3g6s1xYv72ol/pe/Unols=" }))).toEqual([]);
    });
});
