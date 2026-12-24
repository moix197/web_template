/** Which records and fields may reach the AI provider: core's rules, the app's, and what they let out. */
import type { AiEmailPipelineConfig, ContextData, ContextScopeRule } from "../types";
import { pickContextFields, shortenListText, withoutInternalFields } from "./contextFields";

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

const detailFields = (rule: ContextScopeRule) => (rule.kind === "scopedTo" ? (rule.details?.fields ?? []) : []);

/** What of one record its rule lets out. */
function allowedPart(item: Item, rule: ContextScopeRule): Item {
    const part = rule.fields ? pickContextFields(item, [...rule.fields, ...detailFields(rule)]) : withoutInternalFields(item);
    return Object.fromEntries(Object.entries(part).filter(([name]) => !rule.omit?.includes(name)));
}

/** A limited record with its texts cut to `maxChars`; the text of a list between two entries. */
export function shortenTexts(item: Item, rule: ContextScopeRule | undefined, maxChars: number): Item {
    const lists = new Set((rule ? [...(rule.fields ?? []), ...detailFields(rule)] : []).filter((field) => field.includes(".")).map((field) => field.split(".")[0]));
    const shorten = (name: string, value: unknown) => {
        if (typeof value !== "string") return value;
        return lists.has(name) ? shortenListText(value, maxChars) : value.slice(0, maxChars);
    };
    return Object.fromEntries(Object.entries(item).map(([name, value]) => [name, shorten(name, value)]));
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
