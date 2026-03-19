export interface EmailInput {
    subject: string;
    from: string;
    snippet: string;
    hints?: string[];
}

export interface ClassificationPrompt {
    system: string;
    user: string;
}

const INTENT_DEFINITIONS: Record<string, string> = {
    inquiry: "Potential/existing client asking about services, pricing, availability",
    booking_request: "Client wanting to book/reserve/schedule",
    cancellation: "Client wanting to cancel existing booking",
    complaint: "Client expressing dissatisfaction",
    payment_question: "Client asking about invoices/payments/refunds",
    rescheduling: "Client wanting to change date/time",
    feedback: "Client sharing positive/constructive feedback",
    follow_up: "Continuation of existing conversation with a client",
    vendor_outreach: "Someone SELLING to the business, not buying",
    calendar_invite: "Calendar invitations, meeting requests, event RSVPs",
    newsletter: "Newsletters, mailing lists, marketing, automated notifications",
    unrelated: "No connection to business clients/projects/operations",
    spam: "Unsolicited commercial email, phishing, junk",
    unknown: "ONLY when genuinely unclassifiable (should be rare)",
};

export function buildClassificationPrompt(
    email: EmailInput,
    availableIntents: readonly string[],
): ClassificationPrompt {
    const intentDefinitionLines = availableIntents
        .filter((intent) => INTENT_DEFINITIONS[intent])
        .map((intent) => `- ${intent}: ${INTENT_DEFINITIONS[intent]}`)
        .join("\n");

    const system = `You are an email classification assistant for a business. Classify incoming emails by intent and detect the language.

Available intents: ${availableIntents.join(", ")}

Intent definitions:
${intentDefinitionLines}

Disambiguation rules:
- Prefer a specific non-actionable intent over "unknown"
- Calendar keywords or attachments → prefer "calendar_invite"
- Bulk-sent content, digests, unsubscribe mentions → prefer "newsletter"
- When unsure between actionable and non-actionable → prefer non-actionable and set confidence < 0.5

Respond ONLY with a valid JSON object in this exact format:
{
  "intent": "<one of the available intents>",
  "confidence": <number between 0 and 1>,
  "language": "<ISO 639-1 two-letter language code>"
}

Rules:
- "intent" must be exactly one of the available intents listed above.
- "confidence" must be a number between 0.0 and 1.0 reflecting how certain you are.
- "language" must be the ISO 639-1 two-letter code for the primary language of the email (e.g. "en", "es", "fr").
- Output only the JSON object. Do not include markdown, explanation, or any other text.`;

    const hintsLine = email.hints?.length
        ? `\nMetadata hints: ${email.hints.join(", ")}\n`
        : "";

    const user = `Classify this email:

From: ${email.from}
Subject: ${email.subject}
${hintsLine}
${email.snippet}`;

    return { system, user };
}
