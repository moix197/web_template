import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { reportAppSecretStatus, warnIfDerivedKeyUsedByEnabledFeatures } = vi.hoisted(() => ({
    reportAppSecretStatus: vi.fn(),
    warnIfDerivedKeyUsedByEnabledFeatures: vi.fn(),
}));

vi.mock("@moix197/helpers/src/server/appSecrets", () => ({ reportAppSecretStatus }));
vi.mock("../config/env/rules/features", () => ({ warnIfDerivedKeyUsedByEnabledFeatures }));
vi.mock("../config/env/report", () => ({ runEnvCheck: vi.fn() }));
vi.mock("@moix197/rate-limit/server", () => ({ checkClientIpConfiguration: vi.fn() }));
vi.mock("../lib/clientIpConfigReminder", () => ({ startClientIpConfigReminder: vi.fn() }));
// Everything after the startup checks is out of scope here: stop at the first setup import.
vi.mock("../config/setupMailer", () => {
    throw new Error("stop after the startup checks");
});

import { register } from "../instrumentation";

describe("instrumentation: APP_SECRET startup report", () => {
    beforeEach(() => {
        reportAppSecretStatus.mockReset();
        warnIfDerivedKeyUsedByEnabledFeatures.mockReset();
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each([
        [true, false],
        [false, true],
    ])("feature warning returned %s → report once with derivedKeyWarning %s, after it", async (warned, derivedKeyWarning) => {
        vi.stubEnv("NEXT_RUNTIME", "nodejs");
        warnIfDerivedKeyUsedByEnabledFeatures.mockReturnValue(warned);
        await expect(register()).rejects.toThrow();
        expect(warnIfDerivedKeyUsedByEnabledFeatures).toHaveBeenCalledTimes(1);
        expect(warnIfDerivedKeyUsedByEnabledFeatures).toHaveBeenCalledWith(process.env);
        expect(reportAppSecretStatus).toHaveBeenCalledTimes(1);
        expect(reportAppSecretStatus).toHaveBeenCalledWith(process.env, console, { derivedKeyWarning });
        expect(warnIfDerivedKeyUsedByEnabledFeatures.mock.invocationCallOrder[0])
            .toBeLessThan(reportAppSecretStatus.mock.invocationCallOrder[0]!);
    });

    it("skips the report during next build", async () => {
        vi.stubEnv("NEXT_RUNTIME", "nodejs");
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        await expect(register()).rejects.toThrow();
        expect(reportAppSecretStatus).not.toHaveBeenCalled();
        expect(warnIfDerivedKeyUsedByEnabledFeatures).not.toHaveBeenCalled();
    });

    it("does not run on the edge runtime", async () => {
        vi.stubEnv("NEXT_RUNTIME", "edge");
        await register();
        expect(reportAppSecretStatus).not.toHaveBeenCalled();
        expect(warnIfDerivedKeyUsedByEnabledFeatures).not.toHaveBeenCalled();
    });
});
