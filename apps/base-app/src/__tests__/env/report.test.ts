import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runEnvCheck, formatEnvReport } from "../../config/env/report";
import { validateEnv } from "../../config/env/schema";
import { makeEnv } from "./fixtures";

const SECRET = "s3cr3t-value-123";
const invalidProd = { NODE_ENV: "production", AUTH_SECRET: SECRET };

describe("runEnvCheck", () => {
    let warn: ReturnType<typeof vi.spyOn>;
    let error: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    const logged = () => [...warn.mock.calls, ...error.mock.calls].flat().join("\n");

    it("strict (production default) throws once with the full list", () => {
        expect(() => runEnvCheck(invalidProd)).toThrow(/\[env\] 3 error\(s\): DB_CONN_STRING, DB_NAME, SMTP_URL/);
        expect(error).toHaveBeenCalledTimes(1);
        const report = String(error.mock.calls[0][0]);
        for (const name of ["DB_CONN_STRING", "DB_NAME", "SMTP_URL"]) expect(report).toContain(name);
    });

    it("never logs or throws a secret value", () => {
        let thrown = "";
        try { runEnvCheck(invalidProd); } catch (e) { thrown = String(e); }
        expect(logged()).not.toContain(SECRET);
        expect(thrown).not.toContain(SECRET);
    });

    it("warn mode logs but never throws", () => {
        expect(() => runEnvCheck({ ...invalidProd, ENV_CHECK: "warn" })).not.toThrow();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(error).not.toHaveBeenCalled();
    });

    it("defaults to warn outside production", () => {
        expect(() => runEnvCheck({ NODE_ENV: "development" })).not.toThrow();
    });

    it("off skips entirely", () => {
        runEnvCheck({ ...invalidProd, ENV_CHECK: "off" });
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it("skips during next build", () => {
        runEnvCheck({ ...invalidProd, NEXT_PHASE: "phase-production-build" });
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it("unknown ENV_CHECK uses the default and warns naming the variable only", () => {
        expect(() => runEnvCheck({ ...invalidProd, ENV_CHECK: "bogus-mode" })).toThrow();
        expect(logged()).toContain("ENV_CHECK");
        expect(logged()).not.toContain("bogus-mode");
    });

    it("a valid production env logs nothing", () => {
        runEnvCheck(makeEnv());
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
    });

    it("formats an empty report", () => {
        expect(formatEnvReport(validateEnv(makeEnv()))).toBe("[env] no issues");
    });
});
