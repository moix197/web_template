/**
 * Feature-conditional startup checks (poc-workspaces C01). Server-only.
 *
 * The derived payment encryption pair (`PAYMENT_ENCRYPTION_KEY/_SALT` from
 * `APP_SECRET`) encrypts billing and payments credentials and email
 * integration tokens, so the warning names only the features enabled for an
 * enabled industry. Env-pure: reads only the given env map, never
 * `process.env` indirectly. Never logs values (`warnIfDerivedEncryptionKeyInUse`).
 */
import { warnIfDerivedEncryptionKeyInUse } from "@moix197/helpers/src/server/appSecrets";
import { deploymentFeaturesFromEnv, type IndustryFeature } from "../../../lib/industryFeatures";
import { gmailInUse, missingGmail } from "./capabilities";
import { defineEnvRule, isSet, type EnvContext, type EnvIssue, type EnvRule } from "../ruleKit";

const DERIVED_KEY_FEATURES: readonly IndustryFeature[] = ["billing", "payments", "gmail"];

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The deployment's features whose stored credentials use the payment
 * encryption pair; `null` when `ENABLED_INDUSTRIES` is invalid.
 */
export function featuresUsingEncryptionKey(env: Env = process.env): IndustryFeature[] | null {
    const features = deploymentFeaturesFromEnv(env);
    return features ? DERIVED_KEY_FEATURES.filter((feature) => features.has(feature)) : null;
}

/**
 * Warns once when the pair is derived and an enabled feature stores
 * credentials with it. Invalid `ENABLED_INDUSTRIES` → the generic warning
 * (no feature names), so a derived pair is never left unreported.
 */
export function warnIfDerivedKeyUsedByEnabledFeatures(
    env: Env = process.env,
    log: (message: string) => void = console.warn,
): boolean {
    return warnIfDerivedEncryptionKeyInUse(featuresUsingEncryptionKey(env) ?? undefined, env, log);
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
 * capability rule, and a partial Gmail config stays with `gmail`. `files`:
 * covered by `storage` / `vercel-mode`; no rule (every storage variable is
 * already reported there, and silencing `storage-local` would remove an
 * issue). Each check is skipped when `ctx.features` is `null` (invalid
 * `ENABLED_INDUSTRIES`, reported by `enabled-industries`).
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
    {
        id: "feature-gmail",
        feature: "gmail",
        check(ctx) {
            if (!ctx.features?.has("gmail") || gmailInUse(ctx.env)) return [];
            return [
                {
                    rule: "feature-gmail",
                    severity: "warn",
                    names: missingGmail(ctx),
                    message: "Gmail is enabled for an industry but not configured; these variables are missing",
                },
            ];
        },
    },
    {
        id: "feature-realtime",
        feature: "realtime",
        check(ctx) {
            if (!ctx.features || ctx.features.has("realtime")) return [];
            if (ctx.mode !== "self-hosted" || ctx.env.NEXT_PUBLIC_REALTIME_DRIVER?.trim() === "none") return [];
            return [
                {
                    rule: "feature-realtime",
                    severity: "warn",
                    names: ["NEXT_PUBLIC_REALTIME_DRIVER"],
                    message: "realtime is off for every enabled industry; set it to none",
                },
            ];
        },
    },
];

export const featureRules: readonly EnvRule[] = FEATURE_ENV_RULES.map((rule) => defineEnvRule({ id: rule.id, check: rule.check }));
