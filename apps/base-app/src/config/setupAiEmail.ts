import { resolveClassifyMaxBodyChars, resolveMaxBodyChars, setAiEmailConfig } from "@moix197/ai-email/server";
import { setAiConfig } from "@moix197/ai/server";

export function setupAiEmail(): void {
    const apiKey = process.env.AI_LLM_API_KEY ?? "";
    const baseUrl = process.env.AI_LLM_BASE_URL ?? "";

    // Initialize the generic AI config (must happen before any LLM call)
    setAiConfig({ apiKey, baseUrl });

    // Initialize the email-specific config (pipeline settings, rate limits, etc.)
    setAiEmailConfig({
        enabled: apiKey.length > 0,
        apiKey,
        baseUrl,
        classificationModel: process.env.AI_LLM_CLASSIFICATION_MODEL ?? "",
        draftModel: process.env.AI_LLM_DRAFT_MODEL ?? "",
        confidenceThreshold: parseFloat(process.env.AI_CONFIDENCE_THRESHOLD ?? "0.6"),
        // AI_EMAIL_MAX_BODY_CHARS (deprecated fallback: AI_MAX_BODY_CHARS, warned once).
        maxBodyChars: resolveMaxBodyChars(),
        classifyMaxBodyChars: resolveClassifyMaxBodyChars(),
        maxItemsPerCategory: parseInt(process.env.AI_MAX_ITEMS_PER_CATEGORY ?? "5"),
        maxCharsPerItem: parseInt(process.env.AI_MAX_CHARS_PER_ITEM ?? "500"),
        maxDraftRetries: parseInt(process.env.AI_MAX_DRAFT_RETRIES ?? "3"),
        rateLimitMax: parseInt(process.env.AI_RATE_LIMIT_MAX ?? "10"),
        rateLimitDuration: parseInt(process.env.AI_RATE_LIMIT_DURATION ?? "60000"),
    });

    if (!apiKey) {
        console.warn("[AI Email] AI_LLM_API_KEY not set — AI email drafting disabled");
    }
}
