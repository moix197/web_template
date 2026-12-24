/**
 * The product's AI email settings (`aiEmail` in `packages/product/server.ts`).
 * Server-only. What a draft may quote is limited to the sender's own records, so
 * every category needs a rule, and core's rules cannot be loosened.
 */
import { DEFAULT_CONTEXT_SCOPES, type ContextScopeRule } from "@moix197/ai-email/server";
import type { AiIntent, ProductAiEmail, ProductEmailScope, ProductIndustry } from "@moix197/helpers";
import { isProtectedCategory } from "../../lib/protectedCategories";
import { PLAN_CONTENTS } from "../../lib/soldPlanContents";

const FIELD_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;

export interface ResolvedAiEmail {
    contextCategories: Record<string, Partial<Record<AiIntent, string[]>>>;
    toneInstructions: Record<string, string>;
    contextScopes: Record<string, Record<string, ContextScopeRule>>;
}

/** A field, or one inside a list or group. */
const LISTED_FIELD_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/;

type Scopes = Readonly<Record<string, ProductEmailScope>>;
type ScopedTo = Extract<ProductEmailScope, { kind: "scopedTo" }>;

function namesProblem(names: readonly string[] = []): string | null {
    const wrong = names.find((name) => !LISTED_FIELD_PATTERN.test(name));
    return wrong === undefined ? null : `"${wrong}" is not a field name`;
}

function fieldsProblem({ fields, details }: ScopedTo, isOwn: boolean, scopes: Scopes): string | null {
    if (!fields && !isOwn) return "a category that is not the industry's own needs `fields`: what a draft may use of it";
    if (details && !fields) return "`details` need `fields`";
    const problem = namesProblem([...(fields ?? []), ...(details ? [...details.fields, details.idField] : [])]);
    if (problem || !details) return problem;
    const rules: Readonly<Record<string, ContextScopeRule>> = { ...scopes, ...DEFAULT_CONTEXT_SCOPES };
    const isCatalog = Object.hasOwn(rules, details.category) && rules[details.category]?.kind === "catalog";
    return isCatalog ? null : `details "${details.category}": only a catalog, which everybody may see`;
}

function scopeProblem(category: string, rule: ProductEmailScope, scopes: Scopes, own: readonly string[]): string | null {
    if (Object.hasOwn(DEFAULT_CONTEXT_SCOPES, category)) return "core already limits it to the sender";
    if (isProtectedCategory(category)) return "core protects its records";
    if (!own.includes(category) && rule.kind !== "scopedTo") return "a category that is not the industry's own can only hang from one that is (scopedTo)";
    if (rule.kind === "catalog") return namesProblem(rule.fields);
    if (rule.kind !== "scopedTo") return FIELD_PATTERN.test(rule.field) ? namesProblem(rule.fields) : `"${rule.field}" is not a field name`;
    const parent = Object.hasOwn(scopes, rule.parentCategory) ? scopes[rule.parentCategory] : undefined;
    const tiedToSender = parent?.kind === "contactRef" || parent?.kind === "senderEmail";
    if (own.includes(rule.parentCategory) && tiedToSender) return fieldsProblem(rule, own.includes(category), scopes);
    return `its parent "${rule.parentCategory}" must be one of the industry's own, with a contactRef or senderEmail rule`;
}

function industryProblem({ context = {}, scopes = {} }: ProductAiEmail, own: readonly string[]): string | null {
    for (const [category, rule] of Object.entries(scopes)) {
        const problem = scopeProblem(category, rule, scopes, own);
        if (problem) return `scopes "${category}": ${problem}`;
    }
    const withoutRule = Object.values(context).flat().find((category) => !Object.hasOwn(scopes, category) && !Object.hasOwn(DEFAULT_CONTEXT_SCOPES, category));
    return withoutRule === undefined ? null : `context "${withoutRule}": it needs a rule in scopes that says which records are the sender's`;
}

/** A sold plan's details come from the copy kept with the sale; today's plan only fills in for a sale without one. */
function withSavedContents(category: string, rule: ProductEmailScope): ContextScopeRule {
    if (category !== "applied_plans" || rule.kind !== "scopedTo" || rule.details?.category !== "plans") return rule;
    return { ...rule, details: { ...rule.details, savedIn: PLAN_CONTENTS } };
}

/** The settings by industry, in the shape of `aiEmailConfig`. Throws, stopping startup, on one that reaches too far. */
export function resolveProductAiEmail(
    aiEmail: Readonly<Record<string, ProductAiEmail>> = {},
    industries: readonly Pick<ProductIndustry, "key" | "categories">[] = [],
): ResolvedAiEmail {
    const resolved: ResolvedAiEmail = { contextCategories: {}, toneInstructions: {}, contextScopes: {} };
    for (const [key, entry] of Object.entries(aiEmail)) {
        const industry = industries.find((candidate) => candidate.key === key);
        const problem = industry ? industryProblem(entry, Object.keys(industry.categories)) : "it is not an industry of the product";
        if (problem) throw new Error(`packages/product/server.ts, aiEmail "${key}": ${problem}`);
        resolved.contextCategories[key] = Object.fromEntries(Object.entries(entry.context ?? {}).map(([intent, categories]) => [intent, [...categories]]));
        if (entry.tone !== undefined) resolved.toneInstructions[key] = entry.tone;
        resolved.contextScopes[key] = Object.fromEntries(Object.entries(entry.scopes ?? {}).map(([category, rule]) => [category, withSavedContents(category, rule)]));
    }
    return resolved;
}
