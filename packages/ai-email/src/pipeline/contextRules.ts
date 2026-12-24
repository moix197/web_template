/** Which records and fields may reach the AI provider: core's rules, the app's, and what they let out. */
import type { AiEmailPipelineConfig, ContextData, ContextScopeRule } from "../types";
import { pickContextFields, withoutInternalFields } from "./contextFields";

type Item = Record<string, unknown>;

/** The only fields of these records that reach the AI provider: a new field stays out until it is listed here. */
export const DEFAULT_CONTEXT_SCOPES: Readonly<Record<string, ContextScopeRule>> = {
    contacts: { kind: "contact", fields: ["displayName", "givenName", "familyName", "companyName", "kind", "email", "phones.number"] },
    invoices: {
        kind: "senderEmail",
        field: "billToEmail",
        // seqId is the number the customer knows the invoice by
        fields: ["seqId", "kind", "billToName", "billToEmail", "amountDue", "discount", "currency", "status", "periodStart", "periodEnd", "createdAt"],
    },
    plans: { kind: "catalog", fields: ["name", "desc", "price", "discount", "tax", "totalPrice", "currency", "interval", "intervalCount", "status", "features.description"] },
    addons: { kind: "catalog", fields: ["name", "description", "basePrice", "discount", "tax", "totalPrice", "currency", "unit", "status"] },
};

export type ContextRules = Readonly<Record<string, ContextScopeRule>>;

/** Every rule that counts for an industry. */
export function resolveContextRules(config: Pick<AiEmailPipelineConfig, "contextScopes" | "industryContextScopes">, industry: string): ContextRules {
    return { ...DEFAULT_CONTEXT_SCOPES, ...config.contextScopes, ...config.industryContextScopes?.[industry] };
}

/** What of one record its rule lets out. */
function allowedPart(item: Item, rule: ContextScopeRule): Item {
    if (!rule.fields) return withoutInternalFields(item);
    const details = rule.kind === "scopedTo" ? (rule.details?.fields ?? []) : [];
    return pickContextFields(item, [...rule.fields, ...details]);
}

/**
 * Narrows a context to what the rules let out. The prompt is built from the
 * result, also when the context was stored by an older version (a draft that is
 * written again reuses it). A category without a rule loses its records.
 */
export function limitContextData(context: ContextData, rules: ContextRules): ContextData {
    const contactRule = rules.contacts;
    return {
        ...context,
        contactInfo: context.contactInfo && contactRule ? allowedPart(context.contactInfo, contactRule) : null,
        categories: context.categories.map(({ category, items }) => {
            const rule = Object.hasOwn(rules, category) ? rules[category] : undefined;
            return { category, items: rule ? items.map((item) => allowedPart(item, rule)) : [] };
        }),
    };
}
