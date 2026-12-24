import { escapeRegex, type AiIntent } from "@moix197/helpers";
import type { GetDataFromDbFn, IncomingEmail, ModelRegistry } from "@moix197/email-integrations";
import type { ContextData, ContextDetails, ContextScopeRule } from "../types";
import { pickContextFields } from "./contextFields";
import { limitContextData, resolveContextRules, type ContextRules } from "./contextRules";
import { fromEmailField } from "./emailFields";

export { DEFAULT_CONTEXT_SCOPES } from "./contextRules";
export type { ContextScopeRule };

export interface ContextBuilderParams {
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    /** Null until classified; maps to no context categories. */
    intent: AiIntent | null;
    industry: string;
    senderEmail: string;
    threadId?: string | null;
}

export interface ContextBuilderConfig {
    contextCategories: Record<string, Partial<Record<AiIntent, string[]>>>;
    maxItemsPerCategory: number;
    maxCharsPerItem: number;
    /** Overrides/extends DEFAULT_CONTEXT_SCOPES per category. */
    contextScopes?: Record<string, ContextScopeRule>;
    /** By industry, over both. */
    industryContextScopes?: Record<string, Record<string, ContextScopeRule>>;
}

export interface ContextBuilderDeps {
    getDataFromDb: GetDataFromDbFn;
    models: ModelRegistry;
}

/** A record of any context category; its shape is tenant data, opaque here. */
type ContextItem = Record<string, unknown>;

export type ContextBuilderResult = ContextData | { skipped: true; reason: string };

interface SenderScope {
    tenantId: string;
    contact: ContextItem | null;
    /** False when several contacts have the sender's address: whose records are meant is unclear. */
    onlyContact: boolean;
    rules: ContextRules;
    limit: number;
    deps: ContextBuilderDeps;
}

export async function buildContext(
    params: ContextBuilderParams,
    config: ContextBuilderConfig,
    deps: ContextBuilderDeps,
): Promise<ContextBuilderResult> {
    const { incomingEmailId, tenantId, integrationId, intent, industry, senderEmail, threadId } = params;
    const { contextCategories, maxItemsPerCategory, maxCharsPerItem } = config;

    if (!tenantId) {
        throw new Error("contextBuilder requires tenantId");
    }

    const integrations = await deps.getDataFromDb<{ _id: unknown }>({
        category: "emailIntegrations",
        data: { _id: integrationId, tenantId, status: "connected" },
        models: deps.models,
    });
    if (!integrations?.length) {
        return { skipped: true, reason: "integration_disconnected" };
    }

    const { contact: contactInfo, onlyContact } = await findSenderContact(tenantId, senderEmail, deps);
    const scope: SenderScope = {
        tenantId,
        contact: contactInfo,
        onlyContact,
        rules: resolveContextRules(config, industry),
        limit: maxItemsPerCategory,
        deps,
    };

    const categoryNames = (intent === null ? undefined : contextCategories[industry]?.[intent]) ?? [];
    const categories = await Promise.all(
        categoryNames.map(async (category) => ({
            category,
            items: await fetchSenderScopedItems(category, scope),
        })),
    );

    const threadHistory = await buildThreadHistory(
        { tenantId, integrationId, threadId, senderEmail, maxChars: maxCharsPerItem },
        deps,
    );

    const context = limitContextData({ tenantId, incomingEmailId, threadHistory, contactInfo, categories, snapshotGeneratedAt: new Date() }, scope.rules);
    return {
        ...context,
        categories: context.categories.map(({ category, items }) => ({ category, items: items.map((item) => truncateItemStrings(item, maxCharsPerItem)) })),
    };
}

/** Enough to see that an address is not unique. */
const MAX_SENDER_CONTACTS = 5;

/** The contact with the sender's address, whatever its capitals; the same spelling wins when there are several. */
async function findSenderContact(
    tenantId: string,
    senderEmail: string,
    deps: ContextBuilderDeps,
): Promise<{ contact: ContextItem | null; onlyContact: boolean }> {
    if (!senderEmail) return { contact: null, onlyContact: false };
    const contacts =
        (await deps.getDataFromDb<ContextItem>({
            category: "contacts",
            data: { tenantId, email: { $regex: `^${escapeRegex(senderEmail)}$`, $options: "i" } },
            limit: MAX_SENDER_CONTACTS,
            models: deps.models,
        })) ?? [];
    const onlyContact = contacts.length === 1;
    const sameSpelling = contacts.find((contact) => contact.email === senderEmail);
    return { contact: sameSpelling ?? (onlyContact ? (contacts[0] ?? null) : null), onlyContact };
}

/** Returns the sender-only filter for a category, or null when it must not be queried. */
async function resolveSenderFilter(
    category: string,
    scope: SenderScope,
    depth = 0,
): Promise<Record<string, unknown> | null> {
    const rule = scope.rules[category];
    if (!rule) {
        console.warn(`[contextBuilder] No sender scope rule for category "${category}" — excluded from AI context`);
        return null;
    }
    if (rule.kind === "catalog") return {};

    const contact = scope.contact;
    if (!contact?._id) return null;
    if (rule.kind === "contact") return { _id: contact._id };
    if (rule.kind === "contactRef") return { [rule.field]: contact._id };
    if (rule.kind === "senderEmail") return contact.email ? { [rule.field]: contact.email } : null;

    // scopedTo: one level only, and the parent must itself be sender-scoped
    const parentRule = scope.rules[rule.parentCategory];
    if (depth > 0 || !scope.onlyContact || !parentRule || parentRule.kind === "catalog" || parentRule.kind === "scopedTo") return null;
    const parentFilter = await resolveSenderFilter(rule.parentCategory, scope, depth + 1);
    if (!parentFilter) return null;
    const parents = await queryTenantItems(rule.parentCategory, parentFilter, scope);
    const parentIds = parents.map((p) => p._id).filter(Boolean);
    if (parentIds.length === 0) return null;
    return { scope: rule.parentCategory, scopeId: { $in: parentIds } };
}

async function fetchSenderScopedItems(category: string, scope: SenderScope): Promise<ContextItem[]> {
    const filter = await resolveSenderFilter(category, scope);
    if (!filter) return [];
    const items = await queryTenantItems(category, filter, scope);
    const rule = scope.rules[category];
    if (rule?.kind !== "scopedTo" || !rule.fields) return items;
    const { fields } = rule;
    const details = await fetchDetails(items, rule.details, scope);
    return items.map((item) => ({ ...details(item), ...pickContextFields(item, fields) }));
}

const isRecord = (value: unknown): value is ContextItem => typeof value === "object" && value !== null;

/** What each record's own copy, or else the catalog, says about it (what a sold plan includes); nothing when the category is not a catalog. */
async function fetchDetails(
    items: ContextItem[],
    details: ContextDetails | undefined,
    scope: SenderScope,
): Promise<(item: ContextItem) => ContextItem> {
    if (!details || scope.rules[details.category]?.kind !== "catalog") return () => ({});
    const copyOf = (item: ContextItem) => {
        const copy = details.savedIn === undefined ? undefined : item[details.savedIn];
        return isRecord(copy) ? copy : undefined;
    };
    const ids = items.filter((item) => !copyOf(item)).map((item) => item[details.idField]).filter(Boolean);
    const records = ids.length > 0 ? await queryTenantItems(details.category, { _id: { $in: ids } }, scope) : [];
    const byId = new Map(records.map((record) => [String(record._id), record]));
    return (item) => pickContextFields(copyOf(item) ?? byId.get(String(item[details.idField])) ?? {}, details.fields);
}

async function queryTenantItems(
    category: string,
    filter: Record<string, unknown>,
    scope: SenderScope,
): Promise<ContextItem[]> {
    const items = await scope.deps.getDataFromDb<ContextItem>({
        category,
        // tenantId last so a rule can never override it
        data: { ...filter, tenantId: scope.tenantId },
        limit: scope.limit,
        models: scope.deps.models,
    });
    return (items ?? []).slice(0, scope.limit);
}

function senderOf(email: IncomingEmail): string {
    return String(fromEmailField(email?.from) ?? email?.from ?? "").toLowerCase();
}

/** Last 5 messages of this mailbox thread that came from the same sender. */
async function buildThreadHistory(
    args: { tenantId: string; integrationId: string; threadId?: string | null; senderEmail: string; maxChars: number },
    deps: ContextBuilderDeps,
): Promise<ContextData["threadHistory"]> {
    const { tenantId, integrationId, threadId, senderEmail, maxChars } = args;
    if (!threadId) return [];
    const threadEmails = await deps.getDataFromDb<IncomingEmail>({
        category: "incomingEmails",
        data: { tenantId, integrationId, threadId },
        models: deps.models,
    });
    const sender = senderEmail.toLowerCase();
    return (threadEmails ?? [])
        .filter((e) => senderOf(e) === sender)
        .slice(-5)
        .map((e) => ({
            subject: (e.subject ?? "").slice(0, maxChars),
            from: fromEmailField(e.from) ?? e.from ?? "",
            snippet: (e.snippet ?? "").slice(0, maxChars),
            receivedAt: e.receivedAt ?? e.createdAt ?? new Date(),
        }));
}

function truncateItemStrings(item: ContextItem, maxChars: number): ContextItem {
    const result: ContextItem = {};
    for (const [key, value] of Object.entries(item)) {
        result[key] = typeof value === "string" && value.length > maxChars ? value.slice(0, maxChars) : value;
    }
    return result;
}
