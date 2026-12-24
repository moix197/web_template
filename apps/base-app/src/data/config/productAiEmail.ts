/**
 * The product's AI email settings (`aiEmail` in `packages/product/server.ts`).
 * Server-only. What a draft may quote is limited to the sender's own records, so
 * every category needs a rule, and core's rules cannot be loosened.
 */
import { DEFAULT_CONTEXT_SCOPES, type ContextScopeRule } from "@moix197/ai-email/server";
import { listWriteOnlyFields } from "@moix197/helpers/src/writeOnlyFields";
import type { AiIntent, ProductAiEmail, ProductEmailScope, ProductIndustry } from "@moix197/helpers";
import { productExtras } from "../../lib/productExtras";
import { isProtectedCategory } from "../../lib/protectedCategories";
import { ADDED_PLAN_FIELDS, PLAN_CONTENTS, SOLD_PLAN_FIELDS } from "../../lib/soldPlanContents";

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

const listOf = (field: string) => field.split(".")[0] ?? "";
const isAddedToPlans = (field: string) => ADDED_PLAN_FIELDS.includes(listOf(field));

/** A plan list is named by one of its values: a whole list is never sent. */
function isPlanField(field: string): boolean {
    const list = productExtras?.planLists.find(({ name }) => name === listOf(field));
    if (!list) return isAddedToPlans(field);
    return (list.values ?? []).some(({ name }) => field === `${list.name}.${name}`);
}

function planFieldsProblem(fields: readonly string[]): string | null {
    const wrong = fields.find((field) => !LISTED_FIELD_PATTERN.test(field) || !isPlanField(field));
    return wrong === undefined ? null : `planFields: "${wrong}" is not a field the app adds to plans, or a value of one of its plan lists`;
}

function industryProblem({ context = {}, scopes = {}, planFields = [] }: ProductAiEmail, own: readonly string[]): string | null {
    const wrongPlanField = planFieldsProblem(planFields);
    if (wrongPlanField) return wrongPlanField;
    for (const [category, rule] of Object.entries(scopes)) {
        const problem = scopeProblem(category, rule, scopes, own);
        if (problem) return `scopes "${category}": ${problem}`;
    }
    const withoutRule = Object.values(context).flat().find((category) => !Object.hasOwn(scopes, category) && !Object.hasOwn(DEFAULT_CONTEXT_SCOPES, category));
    return withoutRule === undefined ? null : `context "${withoutRule}": it needs a rule in scopes that says which records are the sender's`;
}

/** The details of sold plans, in an industry that sends them. */
function soldPlanDetails(category: string, rule: ProductEmailScope | undefined) {
    return category === "applied_plans" && rule?.kind === "scopedTo" && rule.details?.category === "plans" ? rule.details : undefined;
}

/** A sold plan's details come from the copy kept with the sale; today's plan only fills in for a sale without one. */
function withSavedContents(category: string, rule: ProductEmailScope): ContextScopeRule {
    const details = soldPlanDetails(category, rule);
    if (!details || rule.kind !== "scopedTo") return rule;
    const isKept = (field: string) => SOLD_PLAN_FIELDS.includes(listOf(field));
    const missing = details.fields.filter((field) => !isKept(field));
    if (missing.length > 0) {
        console.warn(`[aiEmail] applied_plans details ${missing.map((field) => `"${field}"`).join(", ")}: a sale keeps no copy of them, so drafts leave them out. Name the sale's own fields (planName, totalPrice) in \`fields\`.`);
    }
    return { ...rule, details: { ...details, fields: details.fields.filter(isKept), savedIn: PLAN_CONTENTS } };
}

/** Stored secrets of a category, or of the catalog its details come from, never leave the server, so no draft gets them either. */
function withoutWriteOnly(category: string, rule: ContextScopeRule, categories: Readonly<Record<string, unknown>>): ContextScopeRule {
    const sources = [category, ...(rule.kind === "scopedTo" && rule.details ? [rule.details.category] : [])];
    const omit = sources.flatMap((source) => listWriteOnlyFields(categories[source])).map(({ name }) => name);
    return omit.length > 0 ? { ...rule, omit } : rule;
}

/** Core's fields of the plans on offer, and what the app names of its own. */
function plansRule({ planFields = [], scopes = {} }: ProductAiEmail): ContextScopeRule {
    const named = [...planFields, ...(soldPlanDetails("applied_plans", scopes.applied_plans)?.fields ?? [])];
    return { kind: "catalog", fields: [...new Set([...(DEFAULT_CONTEXT_SCOPES.plans?.fields ?? []), ...named.filter(isAddedToPlans)])] };
}

function resolveScopes(entry: ProductAiEmail, categories: Readonly<Record<string, unknown>>): Record<string, ContextScopeRule> {
    const scopes = Object.entries(entry.scopes ?? {}).map(([name, rule]) => [name, withoutWriteOnly(name, withSavedContents(name, rule), categories)]);
    return { ...Object.fromEntries(scopes), plans: plansRule(entry) };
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
        resolved.contextScopes[key] = resolveScopes(entry, industry?.categories ?? {});
    }
    return resolved;
}
