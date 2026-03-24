import OpenAI from "openai";
import { buildDraftPrompt } from "../prompts/draftPrompt";
import type { DraftEmailInput } from "../prompts/draftPrompt";
import { generateDraftWithDeepSeek } from "../llm/deepseek";
import type { ContextData, DraftResult } from "../types";

export interface DraftGeneratorParams {
    email: DraftEmailInput;
    contextData: ContextData;
    tone: string;
    businessName: string;
    language: string;
}

export async function generateDraft(
    params: DraftGeneratorParams,
    client: OpenAI,
    model: string,
): Promise<DraftResult> {
    const { email, contextData, tone, businessName, language } = params;

    const prompt = buildDraftPrompt(
        email,
        { contactInfo: contextData.contactInfo, categories: contextData.categories },
        contextData.threadHistory,
        tone,
        businessName,
        language,
    );

    let raw;
    try {
        raw = await generateDraftWithDeepSeek(prompt, client, model);
    } catch {
        return { draftReply: "", summary: "", suggestedActions: [], confidenceScore: 0, tokensUsed: 0 };
    }

    return {
        draftReply: raw.draftReply,
        summary: raw.summary,
        suggestedActions: raw.suggestedActions,
        confidenceScore: raw.confidenceScore,
        tokensUsed: raw.tokensUsed,
    };
}
