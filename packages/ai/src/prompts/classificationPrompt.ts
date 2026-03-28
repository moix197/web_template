import type { ClassifyInput, IntentDefinition, LlmPrompt } from "../types";

export function buildClassificationPrompt(
    input: ClassifyInput,
    availableIntents: IntentDefinition[],
): LlmPrompt {
    const intentNames = availableIntents.map((i) => i.name);

    const intentDefinitionLines = availableIntents
        .map((i) => `- ${i.name}: ${i.description}`)
        .join("\n");

    const system = `You are a content classification assistant. Classify the incoming content by intent and detect the language.

Available intents: ${intentNames.join(", ")}

Intent definitions:
${intentDefinitionLines}

Disambiguation rules:
- Prefer a specific non-actionable intent over "unknown"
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
- "language" must be the ISO 639-1 two-letter code for the primary language of the content (e.g. "en", "es", "fr").
- Output only the JSON object. Do not include markdown, explanation, or any other text.`;

    const hintsLine = input.hints?.length
        ? `\nMetadata hints: ${input.hints.join(", ")}\n`
        : "";

    const fromLine = input.from ? `From: ${input.from}\n` : "";
    const subjectLine = input.subject ? `Subject: ${input.subject}\n` : "";

    const user = `Classify this content:

${fromLine}${subjectLine}${hintsLine}
${input.text}`;

    return { system, user };
}
