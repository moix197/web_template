import { generateResponse } from "@moix197/ai/server";
import type { LlmClient, ContextBlock, GenerateInput } from "@moix197/ai/server";
import type { ContextData, DraftResult } from "../types";

export interface DraftEmailInput {
    subject: string;
    from: string;
    body: string; // already capped by the caller (see fitDraftParamsToInputBudget)
    attachments?: Array<{ filename?: string }>;
}

export interface DraftGeneratorParams {
    email: DraftEmailInput;
    contextData: ContextData;
    tone: string;
    businessName: string;
    language: string;
    userContext?: string | null;
}

/**
 * IMPORTANT: Strips internal Mongo/system fields before sending to LLM.
 * This is a security measure — _id, __v, createdAt, updatedAt, tenantId
 * must never appear in LLM prompts.
 */
function formatContactInfo(contactInfo: ContextData["contactInfo"]): string {
    if (!contactInfo) return "(unknown contact)";
    const { _id, __v, createdAt, updatedAt, tenantId, ...readable } = contactInfo;
    return JSON.stringify(readable, null, 2);
}

function formatCategories(categories: ContextData["categories"]): string {
    if (categories.length === 0) return "(no additional context available)";
    return categories
        .map((cat) => {
            if (cat.items.length === 0) return `[${cat.category}]: (no records)`;
            const items = cat.items
                .map((item, idx) => `  Item ${idx + 1}: ${JSON.stringify(item)}`)
                .join("\n");
            return `[${cat.category}]:\n${items}`;
        })
        .join("\n\n");
}

function formatThreadHistory(threadHistory: ContextData["threadHistory"]): string {
    if (threadHistory.length === 0) return "(no prior thread messages)";
    return threadHistory
        .map(
            (msg) =>
                `From: ${msg.from}\nDate: ${msg.receivedAt.toISOString()}\nSubject: ${msg.subject}\n${msg.snippet}`,
        )
        .join("\n---\n");
}

function buildAttachmentNote(attachments: Array<{ filename?: string }>): string {
    const filenames = attachments.map((a) => a.filename ?? "unnamed").join(", ");
    return `Note: this email has ${attachments.length} attachment(s) (${filenames}) that could not be analyzed. Do not reference attachment contents in your reply.`;
}

/** The generic generation input for a draft: what the prompt is built from (and measured on). */
export function buildDraftGenerateInput(params: DraftGeneratorParams): GenerateInput {
    const { email, contextData, tone, businessName, language, userContext } = params;

    // DB records and prior messages can hold customer-written text: always untrusted data.
    const contextBlocks: ContextBlock[] = [
        {
            label: "Contact Info",
            content: formatContactInfo(contextData.contactInfo),
            trusted: false,
        },
        {
            label: "Context Data",
            content: formatCategories(contextData.categories),
            trusted: false,
        },
        {
            label: "Thread History",
            content: formatThreadHistory(contextData.threadHistory),
            trusted: false,
        },
    ];

    const hasAttachments = email.attachments && email.attachments.length > 0;
    const attachmentNote = hasAttachments ? buildAttachmentNote(email.attachments!) : undefined;

    return {
        content: email.body,
        subject: email.subject,
        from: email.from,
        context: contextBlocks,
        instructions: tone,
        businessName,
        language,
        attachmentNote,
        userContext: userContext ?? undefined,
    };
}

export async function generateDraft(
    params: DraftGeneratorParams,
    client: LlmClient,
    model: string,
): Promise<DraftResult> {
    let result;
    try {
        result = await generateResponse(buildDraftGenerateInput(params), client, model);
    } catch {
        return { draftReply: "", summary: "", suggestedActions: [], confidenceScore: 0, tokensUsed: 0 };
    }

    return {
        draftReply: result.response,
        summary: result.summary,
        suggestedActions: result.suggestedActions,
        confidenceScore: result.confidence,
        tokensUsed: result.tokensUsed,
    };
}
