import { classify } from "@moix197/ai/server";
import type { ClassifyInput, LlmClient, IntentDefinition } from "@moix197/ai/server";
import { AiIntentValues } from "@moix197/helpers";
import type { AiIntent } from "@moix197/helpers";
import type { EmailClassificationResult } from "../types";

export interface EmailInput {
    subject: string;
    from: string;
    /** Plain-text body, already capped for the prompt (see prepareEmailBodyForPrompt). */
    body: string;
    hints?: string[];
}

const SUPPORTED_LANGUAGES = [
    "en", "es", "fr", "de", "it", "pt", "nl", "ru", "zh", "ja",
    "ko", "ar", "hi", "pl", "sv", "da", "no", "fi", "tr",
] as const;

const EMAIL_INTENT_DEFINITIONS: IntentDefinition[] = [
    { name: "inquiry", description: "Potential/existing client asking about services, pricing, availability" },
    { name: "booking_request", description: "Client wanting to book/reserve/schedule" },
    { name: "cancellation", description: "Client wanting to cancel existing booking" },
    { name: "complaint", description: "Client expressing dissatisfaction" },
    { name: "payment_question", description: "Client asking about invoices/payments/refunds" },
    { name: "rescheduling", description: "Client wanting to change date/time" },
    { name: "feedback", description: "Client sharing positive/constructive feedback" },
    { name: "follow_up", description: "Continuation of existing conversation with a client" },
    { name: "vendor_outreach", description: "Someone SELLING to the business, not buying" },
    { name: "calendar_invite", description: "Calendar invitations, meeting requests, event RSVPs" },
    { name: "newsletter", description: "Newsletters, mailing lists, marketing, automated notifications" },
    { name: "unrelated", description: "No connection to business clients/projects/operations" },
    { name: "spam", description: "Unsolicited commercial email, phishing, junk" },
    { name: "unknown", description: "ONLY when genuinely unclassifiable (should be rare)" },
];

/** The generic classification input for an email: what the prompt is built from (and measured on). */
export function buildEmailClassifyInput(email: EmailInput, hints?: string[]): ClassifyInput {
    return {
        text: email.body,
        from: email.from,
        subject: email.subject,
        hints: hints ?? email.hints,
        intents: EMAIL_INTENT_DEFINITIONS,
    };
}

export async function classifyIntent(
    email: EmailInput,
    client: LlmClient,
    model: string,
    hints?: string[],
): Promise<EmailClassificationResult> {
    const generic = await classify(buildEmailClassifyInput(email, hints), client, model);

    const isValidIntent = (AiIntentValues as readonly string[]).includes(generic.intent);
    const intent: AiIntent = isValidIntent ? (generic.intent as AiIntent) : "unknown";
    const intentConfidence = isValidIntent ? generic.confidence : 0;

    const language = (SUPPORTED_LANGUAGES as readonly string[]).includes(generic.language)
        ? generic.language
        : "en";

    return {
        intent,
        intentConfidence,
        detectedLanguage: language,
        tokensUsed: generic.tokensUsed,
    };
}
