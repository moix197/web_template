import type { AiIntent } from "@moix197/helpers";

/**
 * aiEmailConfig — controls the AI email pipeline per industry.
 *
 * contextCategories: maps [industry][intent] -> DB categories to fetch for context.
 * The AI never decides what to query — only the app config does.
 *
 * toneInstructions: per-industry tone guidance passed into the draft prompt (Stage 2).
 * autoDraftIntents: intents that proceed automatically through the full pipeline.
 * skipIntents: intents that are classified but immediately skipped (no draft generated).
 */

type IndustryContextMap = Partial<Record<AiIntent, string[]>>;

export interface AiEmailConfigShape {
    autoDraftIntents: AiIntent[];
    skipIntents: AiIntent[];
    contextCategories: Record<string, IndustryContextMap>;
    toneInstructions: Record<string, string>;
    confidenceThreshold: number;
    maxBodyChars: number;
    maxItemsPerCategory: number;
    maxCharsPerItem: number;
    maxAiContextChars: number;
}

const aiEmailConfig: AiEmailConfigShape = {
    // Intents that automatically proceed to draft generation (Stage 2)
    autoDraftIntents: [
        "inquiry",
        "booking_request",
        "follow_up",
        "payment_question",
        "rescheduling",
    ],

    // Intents that are classified but skipped — no draft generated
    skipIntents: ["spam", "vendor_outreach", "calendar_invite", "newsletter", "unrelated"],

    // Per-industry, per-intent: which DB categories to query for context
    contextCategories: {
        weddings: {
            inquiry: [
                "contacts",
                "weddings",
                "applied_plans",
                "plans",
                "addons",
            ],
            booking_request: ["contacts", "weddings", "applied_plans", "tasks"],
            follow_up: ["contacts", "weddings", "tasks"],
            payment_question: ["contacts", "applied_plans", "invoices"],
            rescheduling: ["contacts", "weddings", "tasks"],
            cancellation: ["contacts", "weddings", "applied_plans"],
            complaint: ["contacts", "weddings", "tasks"],
            feedback: ["contacts", "weddings"],
        },
        gyms: {
            inquiry: ["contacts", "applied_plans"],
            booking_request: ["contacts", "applied_plans"],
            follow_up: ["contacts", "applied_plans"],
            payment_question: ["contacts", "applied_plans", "invoices"],
            cancellation: ["contacts", "applied_plans"],
            complaint: ["contacts"],
            feedback: ["contacts"],
        },
    },

    // Per-industry tone guidance for draft generation (Stage 2)
    toneInstructions: {
        weddings:
            "You are a woman, you audience usually is other women between 18 and 30 years, Respond softly, calmly, warmly, friendly and professionally. This is a wedding planning business. Be empathetic and detail-oriented.",
        gyms: "Respond in a friendly and motivating tone. Keep it concise and action-oriented.",
    },

    // Draft validation threshold — drafts below this confidence are flagged
    confidenceThreshold: 0.6,

    // Max characters of email body to include in prompts (token cost control)
    maxBodyChars: 2000,

    // Max items fetched per context category
    maxItemsPerCategory: 5,

    // Max characters per context item (truncated if longer)
    maxCharsPerItem: 500,

    // Max characters for user-provided AI context instructions
    maxAiContextChars: 600,
};

export default aiEmailConfig;
