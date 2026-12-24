/** Formats an env report and runs the startup check. Names and reasons only, never values. */
import { buildEnvReport, startupEnvRules, validateEnv, type EnvReport } from "./schema";
import type { EnvIssue, EnvMap } from "./ruleKit";

type EnvCheckMode = "strict" | "warn" | "off";

export function formatEnvReport(report: EnvReport): string {
    if (report.issues.length === 0) return "[env] no issues";
    const lines = report.issues.map(
        (issue) => `[env] ${issue.severity.toUpperCase()} ${issue.names.join(", ")}: ${issue.message}`
    );
    return `[env] ${report.errors.length} error(s), ${report.warnings.length} warning(s)\n${lines.join("\n")}`;
}

function resolveMode(env: EnvMap): { mode: EnvCheckMode; unknownValue: boolean } {
    const raw = env.ENV_CHECK?.trim();
    if (raw === "strict" || raw === "warn" || raw === "off") return { mode: raw, unknownValue: false };
    return { mode: env.NODE_ENV === "production" ? "strict" : "warn", unknownValue: !!raw };
}

const unknownModeIssue: EnvIssue = {
    rule: "env-check-mode",
    severity: "warn",
    names: ["ENV_CHECK"],
    message: "unrecognised value; expected strict, warn or off. Using the default",
};

/**
 * Startup check. Never runs during `next build`. `strict` (default in
 * production) throws once with the full report when any error exists;
 * `warn` only logs; `off` skips.
 */
export function runEnvCheck(env: EnvMap = process.env): void {
    if (env.NEXT_PHASE === "phase-production-build") return;
    const { mode, unknownValue } = resolveMode(env);
    if (mode === "off") return;

    const base = validateEnv(env, { rules: startupEnvRules });
    const report = buildEnvReport(unknownValue ? [...base.issues, unknownModeIssue] : base.issues);
    if (report.issues.length === 0) return;

    const text = formatEnvReport(report);
    if (mode === "strict" && report.errors.length > 0) {
        console.error(text);
        const names = [...new Set(report.errors.flatMap((issue) => issue.names))].join(", ");
        throw new Error(`[env] ${report.errors.length} error(s): ${names}`);
    }
    console.warn(text);
}
