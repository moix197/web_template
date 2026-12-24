/**
 * Typed env schema: pure validation of an env map into one report.
 * Hand-written, no dependency. Extend by adding a rule file under `rules/` and
 * one entry in `envRules`; existing rules stay unchanged.
 */
import { serverSettings } from "@moix197/product/server";
import { deploymentFeaturesFromEnv } from "../../lib/industryFeatures";
import type { IndustryFeature } from "../../industries/_core/features";
import { DERIVED_SECRETS_AVAILABLE, SYSTEM_IDS_REQUIRED } from "./flags";
import { capabilityRules } from "./rules/capabilities";
import { coreRules } from "./rules/core";
import { featureRules } from "./rules/features";
import { industryRules } from "./rules/industries";
import { knobRules } from "./rules/knobs";
import { modeRules } from "./rules/modes";
import { buildProductEnvRules } from "./rules/product";
import { systemIdRules } from "./rules/systemIds";
import { isSet, type EnvContext, type EnvFlags, type EnvIssue, type EnvMap, type EnvMode, type EnvRule } from "./ruleKit";

export * from "./ruleKit";

export const envRules: EnvRule[] = [...coreRules, ...modeRules, ...capabilityRules, ...systemIdRules, ...knobRules, ...industryRules, ...featureRules];

/** What startup and `npm run env:check` apply: core's rules, always all of them, then the product's. */
export const startupEnvRules: readonly EnvRule[] = [...envRules, ...buildProductEnvRules(serverSettings.envRules ?? [])];

export interface EnvReport {
    issues: readonly EnvIssue[];
    errors: readonly EnvIssue[];
    warnings: readonly EnvIssue[];
}

export function getEnvMode(env: EnvMap): EnvMode {
    return isSet(env, "VERCEL") ? "vercel" : "self-hosted";
}

export const defaultEnvFlags: EnvFlags = {
    systemIdsRequired: SYSTEM_IDS_REQUIRED,
    derivedSecretsAvailable: DERIVED_SECRETS_AVAILABLE,
};

export function buildEnvReport(issues: readonly EnvIssue[]): EnvReport {
    return {
        issues,
        errors: issues.filter((issue) => issue.severity === "error"),
        warnings: issues.filter((issue) => issue.severity === "warn"),
    };
}

export function validateEnv(
    env: EnvMap,
    opts: { rules?: readonly EnvRule[]; flags?: EnvFlags; features?: ReadonlySet<IndustryFeature> | null } = {}
): EnvReport {
    const ctx: EnvContext = {
        env,
        mode: getEnvMode(env),
        production: env.NODE_ENV === "production",
        flags: opts.flags ?? defaultEnvFlags,
        features: opts.features !== undefined ? opts.features : deploymentFeaturesFromEnv(env),
    };
    return buildEnvReport((opts.rules ?? envRules).flatMap((rule) => rule.check(ctx)));
}
