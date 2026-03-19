import OpenAI from "openai";
import { AiIntentValues } from "@moix197/helpers";
import type { AiIntent } from "@moix197/helpers";
import { classifyWithDeepSeek } from "../llm/deepseek";
import type { EmailInput } from "../llm/deepseek";
import type { ClassificationResult } from "../types";

const SUPPORTED_LANGUAGES = [
    "en", "es", "fr", "de", "it", "pt", "nl", "ru", "zh", "ja",
    "ko", "ar", "hi", "pl", "sv", "da", "no", "fi", "tr",
] as const;

export async function classifyIntent(
    email: EmailInput,
    client: OpenAI,
    model: string,
    hints?: string[],
): Promise<ClassificationResult> {
    const emailWithHints: EmailInput = hints?.length ? { ...email, hints } : email;
    const raw = await classifyWithDeepSeek(emailWithHints, AiIntentValues, client, model);

    const isValidIntent = (AiIntentValues as readonly string[]).includes(raw.intent);
    const intent: AiIntent = isValidIntent ? (raw.intent as AiIntent) : "unknown";
    const intentConfidence = isValidIntent ? raw.confidence : 0;

    const language = (SUPPORTED_LANGUAGES as readonly string[]).includes(raw.language)
        ? raw.language
        : "en";

    return {
        intent,
        intentConfidence,
        detectedLanguage: language,
        tokensUsed: raw.tokensUsed,
    };
}
