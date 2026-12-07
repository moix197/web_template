import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { checkClientIpConfiguration, startClientIpConfigReminder } = vi.hoisted(() => ({
    checkClientIpConfiguration: vi.fn(),
    startClientIpConfigReminder: vi.fn(),
}));

vi.mock("@moix197/rate-limit/server", () => ({ checkClientIpConfiguration }));
vi.mock("../lib/clientIpConfigReminder", () => ({ startClientIpConfigReminder }));
// Everything after the check is out of scope here: stop at the first setup import.
vi.mock("../config/setupMailer", () => {
    throw new Error("stop after the client IP check");
});

import { register } from "../instrumentation";

describe("instrumentation: client IP configuration check", () => {
    beforeEach(() => {
        checkClientIpConfiguration.mockReset();
        startClientIpConfigReminder.mockReset();
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    // Regression: default Docker booted with every per-IP limit silently off.
    it("runs the client IP check first on the Node.js runtime", async () => {
        vi.stubEnv("NEXT_RUNTIME", "nodejs");
        await expect(register()).rejects.toThrow();
        expect(checkClientIpConfiguration).toHaveBeenCalledTimes(1);
        expect(startClientIpConfigReminder).toHaveBeenCalledTimes(1);
    });

    it("aborts startup when the strict check throws", async () => {
        vi.stubEnv("NEXT_RUNTIME", "nodejs");
        checkClientIpConfiguration.mockImplementation(() => {
            throw new Error("PER-IP RATE LIMITS ARE DISABLED");
        });
        await expect(register()).rejects.toThrow("PER-IP RATE LIMITS ARE DISABLED");
        expect(startClientIpConfigReminder).not.toHaveBeenCalled();
    });

    it("skips the check during next build", async () => {
        vi.stubEnv("NEXT_RUNTIME", "nodejs");
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        await expect(register()).rejects.toThrow();
        expect(checkClientIpConfiguration).not.toHaveBeenCalled();
    });

    it("does not run on the edge runtime", async () => {
        vi.stubEnv("NEXT_RUNTIME", "edge");
        await register();
        expect(checkClientIpConfiguration).not.toHaveBeenCalled();
        expect(startClientIpConfigReminder).not.toHaveBeenCalled();
    });
});
