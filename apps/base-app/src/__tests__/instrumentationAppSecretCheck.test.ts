import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { reportAppSecretStatus } = vi.hoisted(() => ({ reportAppSecretStatus: vi.fn() }));

vi.mock("@moix197/helpers/src/server/appSecrets", () => ({ reportAppSecretStatus }));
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
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("reports the APP_SECRET status once on the Node.js runtime", async () => {
        vi.stubEnv("NEXT_RUNTIME", "nodejs");
        await expect(register()).rejects.toThrow();
        expect(reportAppSecretStatus).toHaveBeenCalledTimes(1);
    });

    it("skips the report during next build", async () => {
        vi.stubEnv("NEXT_RUNTIME", "nodejs");
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        await expect(register()).rejects.toThrow();
        expect(reportAppSecretStatus).not.toHaveBeenCalled();
    });

    it("does not run on the edge runtime", async () => {
        vi.stubEnv("NEXT_RUNTIME", "edge");
        await register();
        expect(reportAppSecretStatus).not.toHaveBeenCalled();
    });
});
