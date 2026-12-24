import type { AiIntent } from "@moix197/helpers";
import type { GetDataFromDbFn, IncomingEmail, ModelRegistry } from "@moix197/email-integrations";
import type { ContextData, ContextScopeRule } from "../types";
import { fromEmailField } from "./emailFields";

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

export const DEFAULT_CONTEXT_SCOPES: Record<string, ContextScopeRule> = {
    contacts: { kind: "contact" },
    weddings: { kind: "contactRef", field: "contacts.contactId" },
    applied_plans: { kind: "scopedTo", parentCategory: "weddings" },
    tasks: { kind: "scopedTo", parentCategory: "weddings" },
    invoices: { kind: "senderEmail", field: "billToEmail" },
    plans: { kind: "catalog" },
    addons: { kind: "catalog" },
};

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
    rules: Record<string, ContextScopeRule>;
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

    const contactInfo = await findSenderContact(tenantId, senderEmail, deps);
    const scope: SenderScope = {
        tenantId,
        contact: contactInfo,
        rules: { ...DEFAULT_CONTEXT_SCOPES, ...config.contextScopes, ...config.industryContextScopes?.[industry] },
        limit: maxItemsPerCategory,
        deps,
    };

    const categoryNames = (intent === null ? undefined : contextCategories[industry]?.[intent]) ?? [];
    const categories = await Promise.all(
        categoryNames.map(async (category) => ({
            category,
            items: (await fetchSenderScopedItems(category, scope)).map((item) =>
                truncateItemStrings(item, maxCharsPerItem),
            ),
        })),
    );

    const threadHistory = await buildThreadHistory(
        { tenantId, integrationId, threadId, senderEmail, maxChars: maxCharsPerItem },
        deps,
    );

    return {
        tenantId,
        incomingEmailId,
        threadHistory,
        contactInfo,
        categories,
        snapshotGeneratedAt: new Date(),
    };
}

async function findSenderContact(
    tenantId: string,
    senderEmail: string,
    deps: ContextBuilderDeps,
): Promise<ContextItem | null> {
    if (!senderEmail) return null;
    const contacts = await deps.getDataFromDb<ContextItem>({
        category: "contacts",
        data: { tenantId, email: senderEmail },
        limit: 1,
        models: deps.models,
    });
    return contacts?.[0] ?? null;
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
    if (depth > 0 || !parentRule || parentRule.kind === "catalog" || parentRule.kind === "scopedTo") return null;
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
    return queryTenantItems(category, filter, scope);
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
