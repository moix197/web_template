import type { GenerationResult, PolicyViolation, ValidationConfig } from "./types";

const DEFAULT_MIN_RESPONSE_LENGTH = 10;
const DEFAULT_MAX_RESPONSE_LENGTH = 5000;

const INJECTION_SIGNALS = [
    "ignore previous instructions",
    "ignore all previous",
    "disregard previous",
    "forget previous instructions",
    "new instructions:",
    "you are now",
    "act as if",
    "pretend you are",
    "system: ",
] as const;

export function validateResponse(
    result: GenerationResult,
    config: ValidationConfig,
): PolicyViolation[] {
    const violations: PolicyViolation[] = [];
    const minLength = config.minResponseLength ?? DEFAULT_MIN_RESPONSE_LENGTH;
    const maxLength = config.maxResponseLength ?? DEFAULT_MAX_RESPONSE_LENGTH;

    if (result.confidence < config.confidenceThreshold) {
        violations.push({
            type: "low_confidence",
            message: `Confidence score ${result.confidence} is below threshold ${config.confidenceThreshold}`,
        });
    }

    if (result.response.length < minLength) {
        violations.push({
            type: "response_too_short",
            message: `Response is ${result.response.length} chars, minimum is ${minLength}`,
        });
    }

    if (result.response.length > maxLength) {
        violations.push({
            type: "response_too_long",
            message: `Response is ${result.response.length} chars, maximum is ${maxLength}`,
        });
    }

    const responseLower = result.response.toLowerCase();

    for (const phrase of config.bannedPhrases ?? []) {
        if (responseLower.includes(phrase.toLowerCase())) {
            violations.push({
                type: "banned_phrase",
                message: `Response contains banned phrase: "${phrase}"`,
            });
        }
    }

    for (const signal of INJECTION_SIGNALS) {
        if (responseLower.includes(signal.toLowerCase())) {
            violations.push({
                type: "prompt_injection_signal",
                message: `Response contains potential prompt injection signal: "${signal}"`,
            });
        }
    }

    return violations;
}
