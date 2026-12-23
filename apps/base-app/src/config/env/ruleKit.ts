/**
 * Types and helpers shared by `schema.ts` and the rule files. Lives apart from
 * `schema.ts` so rule files can import it without an import cycle (`schema.ts`
 * imports the rule files to build `envRules`). `schema.ts` re-exports all of it.
 */
import type { z } from "zod";
import { isUsableAppSecret } from "@moix197/helpers/src/server/appSecrets";
import type { IndustryFeature } from "../../industries/_core/features";

export type EnvMap = Readonly<Record<string, string | undefined>>;
export type EnvMode = "vercel" | "self-hosted";
export type Severity = "error" | "warn";

export interface EnvFlags {
    systemIdsRequired: boolean;
    derivedSecretsAvailable: boolean;
}

export interface EnvContext {
    env: EnvMap;
    mode: EnvMode;
    production: boolean;
    flags: EnvFlags;
    /** Features some enabled workspace industry has; `null` when `ENABLED_INDUSTRIES` is invalid. */
    features: ReadonlySet<IndustryFeature> | null;
}

export interface EnvIssue {
    rule: string;
    severity: Severity;
    /** Variable names only; never values. */
    names: readonly string[];
    message: string;
}

export interface EnvRule {
    id: string;
    /** Pure. `[]` = satisfied or not applicable. */
    check(ctx: EnvContext): readonly EnvIssue[];
}

export const defineEnvRule = (rule: EnvRule): EnvRule => rule;

/** Set and non-empty after trim. */
export function isSet(env: EnvMap, name: string): boolean {
    return (env[name]?.trim() ?? "") !== "";
}

/**
 * Leaf format check: true when the raw `env[name]` (unset = `undefined`) parses
 * with `schema`. Schemas trim themselves when the check ignores whitespace.
 * Returns only a boolean so no value can leak into an issue.
 */
export function matchesSchema(env: EnvMap, name: string, schema: z.ZodType): boolean {
    return schema.safeParse(env[name]).success;
}

export function anySet(env: EnvMap, names: readonly string[]): boolean {
    return names.some((name) => isSet(env, name));
}

/** Own variable set, or derivable from a usable `APP_SECRET` when derivation exists. */
export function secretOk(ctx: EnvContext, name: string): boolean {
    if (isSet(ctx.env, name)) return true;
    return ctx.flags.derivedSecretsAvailable && isUsableAppSecret(ctx.env.APP_SECRET);
}

/**
 * The one way to declare an ERROR: an error in production, a warning elsewhere.
 * Allowed only when the condition already breaks startup or sign-in today
 * (the rollout rule in the env-check plan), or when running at all is unsafe
 * for everyone (`placeholder-secret`).
 */
export function prodError(ctx: EnvContext): Severity {
    return ctx.production ? "error" : "warn";
}

/** Alias for extension rules; the justification must cite the rollout rule. */
export const errorIfBreaksToday = prodError;
