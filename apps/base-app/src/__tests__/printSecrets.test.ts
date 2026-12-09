/**
 * `secrets:print` guards and output: it never prints without the explicit
 * consent flag, refuses a non-TTY stdout unless `--force`, refuses an
 * unusable APP_SECRET, and never prints an explicitly configured value.
 */
import { describe, it, expect } from "vitest";
import { describeSecretSources } from "@moix197/helpers/src/server/appSecrets";
import {
    PRINT_SECRETS_CONSENT_FLAG,
    checkPrintSecretsGuards,
    formatSecretsReport,
} from "../lib/printSecrets";

const V = "0123456789abcdef0123456789abcdef";

describe("checkPrintSecretsGuards", () => {
    it("uses the documented consent flag", () => {
        expect(PRINT_SECRETS_CONSENT_FLAG).toBe("--i-understand-this-prints-secrets");
    });

    it("refuses without the consent flag (exit 2), even in a terminal", () => {
        expect(checkPrintSecretsGuards({ argv: [], isTTY: true })).toEqual(
            expect.objectContaining({ ok: false, exitCode: 2 }),
        );
        expect(checkPrintSecretsGuards({ argv: ["--force"], isTTY: false })).toEqual(
            expect.objectContaining({ ok: false, exitCode: 2 }),
        );
    });

    it("refuses a non-TTY stdout without --force (exit 2)", () => {
        expect(checkPrintSecretsGuards({ argv: [PRINT_SECRETS_CONSENT_FLAG], isTTY: false })).toEqual(
            expect.objectContaining({ ok: false, exitCode: 2 }),
        );
    });

    it("allows the flag in a terminal, or with --force when piped", () => {
        expect(checkPrintSecretsGuards({ argv: [PRINT_SECRETS_CONSENT_FLAG], isTTY: true })).toEqual({ ok: true });
        expect(checkPrintSecretsGuards({ argv: [PRINT_SECRETS_CONSENT_FLAG, "--force"], isTTY: false })).toEqual({ ok: true });
    });

    it("refuses a set but unusable APP_SECRET (exit 1) without echoing it", () => {
        const result = checkPrintSecretsGuards({
            argv: [PRINT_SECRETS_CONSENT_FLAG],
            isTTY: true,
            appSecret: "too-short-secret",
        });
        expect(result).toEqual(expect.objectContaining({ ok: false, exitCode: 1 }));
        expect(JSON.stringify(result)).not.toContain("too-short-secret");
    });

    it("allows an unset or usable APP_SECRET", () => {
        const argv = [PRINT_SECRETS_CONSENT_FLAG];
        expect(checkPrintSecretsGuards({ argv, isTTY: true, appSecret: undefined })).toEqual({ ok: true });
        expect(checkPrintSecretsGuards({ argv, isTTY: true, appSecret: "   " })).toEqual({ ok: true });
        expect(checkPrintSecretsGuards({ argv, isTTY: true, appSecret: V })).toEqual({ ok: true });
    });
});

describe("formatSecretsReport", () => {
    it("prints derived values as NAME=value", () => {
        const lines = formatSecretsReport(describeSecretSources({ APP_SECRET: V }));
        expect(lines).toContain("CRON_SECRET=2fea85418cfef59c1500d4a1b9a6a35bcb1138e0f18f19a5eabd2dd1b2527795");
        expect(lines).toContain("HEALTH_SECRET=171cc949ce671b062f41401e7eb00e80815ecc05f714f9ae4f557fe88359a47c");
        expect(lines).toContain("EMAIL_INTEGRATION_STATE_SECRET=2d6b46e136cf25b1acaab8eb1a35eb25308cbcfa74760eeb36cde14241b49593");
    });

    it("never prints an explicit value", () => {
        const lines = formatSecretsReport(describeSecretSources({ APP_SECRET: V, CRON_SECRET: "x", NEXTAUTH_SECRET: "nx-secret" }));
        expect(lines).toContain("CRON_SECRET=(explicit, not printed)");
        expect(lines).toContain("AUTH_SECRET=(explicit, not printed)");
        expect(lines.join("\n")).not.toMatch(/=x$/m);
        expect(lines.join("\n")).not.toContain("nx-secret");
    });

    it("ignores a value attached to a non-derived entry", () => {
        const lines = formatSecretsReport([{ name: "CRON_SECRET", source: "explicit", value: "x" }]);
        expect(lines).toEqual(["CRON_SECRET=(explicit, not printed)"]);
    });

    it("marks secrets that are neither set nor derivable as missing", () => {
        const lines = formatSecretsReport(describeSecretSources({ VERCEL: "1", APP_SECRET: V }));
        expect(lines).toContain("CRON_SECRET=(missing)");
        expect(formatSecretsReport(describeSecretSources({}))).toContain("HEALTH_SECRET=(missing)");
    });
});
