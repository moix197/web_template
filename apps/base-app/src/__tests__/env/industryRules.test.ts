import { describe, expect, it } from "vitest";
import { formatEnvReport } from "../../config/env/report";
import { industryRules } from "../../config/env/rules/industries";
import { validateEnv } from "../../config/env/schema";
import { makeEnv } from "./fixtures";

const check = (ENABLED_INDUSTRIES: string | undefined, NODE_ENV: string) =>
    validateEnv(makeEnv({ ENABLED_INDUSTRIES, NODE_ENV }), { rules: industryRules });

describe("enabled-industries rule", () => {
    it.each([
        [undefined, "production"],
        ["", "production"],
        [" workshop , kiosk ", "production"],
    ])("%s in %s -> no issue", (value, nodeEnv) => {
        expect(check(value, nodeEnv).issues).toEqual([]);
    });

    it("unknown key in production is one error on ENABLED_INDUSTRIES", () => {
        expect(check("workshop,nope", "production").issues).toEqual([
            expect.objectContaining({ rule: "enabled-industries", severity: "error", names: ["ENABLED_INDUSTRIES"] }),
        ]);
    });

    it("unknown key in development is one warning", () => {
        const { issues } = check("workshop,nope", "development");
        expect(issues).toHaveLength(1);
        expect(issues[0]!.severity).toBe("warn");
    });

    it("report names the variable and known keys but never the value", () => {
        const text = formatEnvReport(check("workshop,nope", "production"));
        expect(text).toContain("ERROR ENABLED_INDUSTRIES");
        expect(text).toContain("workshop");
        expect(text).not.toContain("nope");
    });

    it("is part of the default rule set", () => {
        const report = validateEnv(makeEnv({ ENABLED_INDUSTRIES: "nope" }));
        expect(report.errors.map((issue) => issue.rule)).toContain("enabled-industries");
    });
});
