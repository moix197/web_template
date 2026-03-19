export interface EmailInput {
    subject: string;
    from: string;
    snippet: string;
}

export interface ClassificationPrompt {
    system: string;
    user: string;
}

export function buildClassificationPrompt(
    email: EmailInput,
    availableIntents: readonly string[],
): ClassificationPrompt {
    const system = `You are an email classification assistant for a business. Classify incoming emails by intent and detect the language.

Available intents: ${availableIntents.join(", ")}

Respond ONLY with a valid JSON object in this exact format:
{
  "intent": "<one of the available intents>",
  "confidence": <number between 0 and 1>,
  "language": "<ISO 639-1 two-letter language code>"
}

Rules:
- "intent" must be exactly one of the available intents listed above.
- If the email does not clearly match any intent, use "unknown".
- "confidence" must be a number between 0.0 and 1.0 reflecting how certain you are.
- "language" must be the ISO 639-1 two-letter code for the primary language of the email (e.g. "en", "es", "fr").
- Output only the JSON object. Do not include markdown, explanation, or any other text.`;

    const user = `Classify this email:

From: ${email.from}
Subject: ${email.subject}

${email.snippet}`;

    return { system, user };
}
