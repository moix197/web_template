import { DEFAULT_CONTEXT_SCOPES, type ContextScopeRule } from "@moix197/ai-email/server";
import type { AiIntent } from "@moix197/helpers";
import { settings } from "@moix197/product";
import { serverSettings } from "@moix197/product/server";
import { productExtras } from "../../lib/productExtras";
import { resolveProductAiEmail } from "./productAiEmail";

/**
 * aiEmailConfig — controls the AI email pipeline per industry.
 *
 * contextCategories: maps [industry][intent] -> DB categories to fetch for context.
 * The AI never decides what to query — only the app config does.
 *
 * The product folder adds its industries' (`aiEmail` in `packages/product/server.ts`).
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
    /** Core's rules that depend on the app's settings. */
    contextScopes: Record<string, ContextScopeRule>;
    /** By [industry][category]: which records belong to the sender. */
    industryContextScopes: Record<string, Record<string, ContextScopeRule>>;
    confidenceThreshold: number;
    maxBodyChars: number;
    maxItemsPerCategory: number;
    maxCharsPerItem: number;
    maxAiContextChars: number;
}

const product = resolveProductAiEmail(serverSettings.aiEmail, settings.industries);

/** The form fields of the lists the product adds to plans: what a plan includes. */
const planListFields = (productExtras?.planLists ?? []).flatMap(({ name, values }) => (values ?? []).map((field) => `${name}.${field.name}`));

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
    contextCategories: product.contextCategories,

    // Per-industry tone guidance for draft generation (Stage 2)
    toneInstructions: product.toneInstructions,

    contextScopes: { plans: { kind: "catalog", fields: [...(DEFAULT_CONTEXT_SCOPES.plans?.fields ?? []), ...planListFields] } },

    industryContextScopes: product.contextScopes,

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
