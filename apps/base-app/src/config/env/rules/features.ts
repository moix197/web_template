/**
 * Feature-conditional startup checks (poc-workspaces C01). Server-only.
 *
 * The derived payment encryption pair (`PAYMENT_ENCRYPTION_KEY/_SALT` from
 * `APP_SECRET`) encrypts billing and payments credentials and email
 * integration tokens, so the warning names only the features enabled for an
 * enabled industry. Never logs values (`warnIfDerivedEncryptionKeyInUse`).
 */
import { warnIfDerivedEncryptionKeyInUse } from "@moix197/helpers/src/server/appSecrets";
import { deploymentHasFeature, type IndustryFeature } from "../../../lib/industryFeatures";
import { defineEnvRule, isSet, type EnvContext, type EnvIssue, type EnvRule } from "../ruleKit";

const DERIVED_KEY_FEATURES: readonly IndustryFeature[] = ["billing", "payments", "gmail"];

/** The deployment's features whose stored credentials use the payment encryption pair. */
export function featuresUsingEncryptionKey(): IndustryFeature[] {
    return DERIVED_KEY_FEATURES.filter(deploymentHasFeature);
}

/** Warns once when the pair is derived and an enabled feature stores credentials with it. */
export function warnIfDerivedKeyUsedByEnabledFeatures(
    env: Readonly<Record<string, string | undefined>> = process.env,
    log: (message: string) => void = console.warn,
): boolean {
    return warnIfDerivedEncryptionKeyInUse(featuresUsingEncryptionKey(), env, log);
}

interface FeatureEnvRule {
    id: string;
    feature: IndustryFeature;
    check(ctx: EnvContext): readonly EnvIssue[];
}

const AI_EMAIL_NAMES = ["AI_LLM_API_KEY", "AI_LLM_BASE_URL"] as const;

/**
 * Feature-gated env rules: warnings only, additive (they never replace an
 * existing rule's issue). A partially set AI pair stays with the `ai-email`
 * capability rule. `files` has no rule: `storage` / `vercel-mode` already
 * report every storage variable. Each check is skipped when `ctx.features`
 * is `null` (invalid `ENABLED_INDUSTRIES`, reported by `enabled-industries`).
 */
export const FEATURE_ENV_RULES: readonly FeatureEnvRule[] = [
    {
        id: "feature-ai-email",
        feature: "aiEmail",
        check(ctx) {
            if (!ctx.features?.has("aiEmail")) return [];
            if (AI_EMAIL_NAMES.some((name) => isSet(ctx.env, name))) return [];
            return [
                {
                    rule: "feature-ai-email",
                    severity: "warn",
                    names: AI_EMAIL_NAMES,
                    message: "AI email is enabled for an industry but not configured; set both variables",
                },
            ];
        },
    },
];

export const featureRules: readonly EnvRule[] = FEATURE_ENV_RULES.map((rule) => defineEnvRule({ id: rule.id, check: rule.check }));
