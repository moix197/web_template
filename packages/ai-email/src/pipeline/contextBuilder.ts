import type { AiIntent } from "@moix197/helpers";
import type { ContextData } from "../types";

export interface ContextBuilderParams {
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    intent: AiIntent;
    industry: string;
    senderEmail: string;
    threadId?: string;
}

export interface ContextBuilderConfig {
    contextCategories: Record<string, Partial<Record<AiIntent, string[]>>>;
    maxItemsPerCategory: number;
    maxCharsPerItem: number;
}

export interface ContextBuilderDeps {
    getDataFromDb: (args: any) => Promise<any[]>;
    models: any;
}

export type ContextBuilderResult = ContextData | { skipped: true; reason: string };

export async function buildContext(
    params: ContextBuilderParams,
    config: ContextBuilderConfig,
    deps: ContextBuilderDeps,
): Promise<ContextBuilderResult> {
    const { incomingEmailId, tenantId, integrationId, intent, industry, senderEmail, threadId } = params;
    const { contextCategories, maxItemsPerCategory, maxCharsPerItem } = config;
    const { getDataFromDb, models } = deps;

    if (!tenantId) {
        throw new Error("contextBuilder requires tenantId");
    }

    const integrations = await getDataFromDb({
        category: "emailIntegrations",
        data: { _id: integrationId, status: "connected" },
        models,
    });
    if (!integrations?.length) {
        return { skipped: true, reason: "integration_disconnected" };
    }

    const categoryNames = contextCategories[industry]?.[intent] ?? [];

    const contacts = await getDataFromDb({
        category: "contacts",
        data: { tenantId, email: senderEmail },
        models,
    });
    const contactInfo = contacts?.[0] ?? null;

    const categories = await Promise.all(
        categoryNames.map(async (category) => {
            const items = await getDataFromDb({
                category,
                data: { tenantId },
                limit: maxItemsPerCategory,
                models,
            });
            const limited = (items ?? []).slice(0, maxItemsPerCategory);
            return {
                category,
                items: limited.map((item: Record<string, any>) => truncateItemStrings(item, maxCharsPerItem)),
            };
        }),
    );

    let threadHistory: ContextData["threadHistory"] = [];
    if (threadId) {
        const threadEmails = await getDataFromDb({
            category: "incomingEmails",
            data: { tenantId, threadId },
            models,
        });
        threadHistory = (threadEmails ?? [])
            .slice(-5)
            .map((e: any) => ({
                subject: (e.subject ?? "").slice(0, maxCharsPerItem),
                from: e.from?.email ?? e.from ?? "",
                snippet: (e.snippet ?? "").slice(0, maxCharsPerItem),
                receivedAt: e.receivedAt ?? e.createdAt ?? new Date(),
            }));
    }

    return {
        tenantId,
        incomingEmailId,
        threadHistory,
        contactInfo,
        categories,
        snapshotGeneratedAt: new Date(),
    };
}

function truncateItemStrings(item: Record<string, any>, maxChars: number): Record<string, any> {
    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(item)) {
        result[key] = typeof value === "string" && value.length > maxChars ? value.slice(0, maxChars) : value;
    }
    return result;
}
