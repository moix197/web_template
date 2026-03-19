import type { DraftResult } from "../types";

export interface PolicyViolation {
    type: string;
    message: string;
}

export interface PolicyValidatorConfig {
    confidenceThreshold: number;
    minDraftLength?: number;
    maxDraftLength?: number;
    bannedPhrases?: string[];
}

const DEFAULT_MIN_DRAFT_LENGTH = 10;
const DEFAULT_MAX_DRAFT_LENGTH = 5000;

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

export function validateDraft(draft: DraftResult, config: PolicyValidatorConfig): PolicyViolation[] {
    const violations: PolicyViolation[] = [];
    const minLength = config.minDraftLength ?? DEFAULT_MIN_DRAFT_LENGTH;
    const maxLength = config.maxDraftLength ?? DEFAULT_MAX_DRAFT_LENGTH;

    if (draft.confidenceScore < config.confidenceThreshold) {
        violations.push({
            type: "low_confidence",
            message: `Confidence score ${draft.confidenceScore} is below threshold ${config.confidenceThreshold}`,
        });
    }

    if (draft.draftReply.length < minLength) {
        violations.push({
            type: "draft_too_short",
            message: `Draft reply is ${draft.draftReply.length} chars, minimum is ${minLength}`,
        });
    }

    if (draft.draftReply.length > maxLength) {
        violations.push({
            type: "draft_too_long",
            message: `Draft reply is ${draft.draftReply.length} chars, maximum is ${maxLength}`,
        });
    }

    const draftLower = draft.draftReply.toLowerCase();

    for (const phrase of config.bannedPhrases ?? []) {
        if (draftLower.includes(phrase.toLowerCase())) {
            violations.push({
                type: "banned_phrase",
                message: `Draft contains banned phrase: "${phrase}"`,
            });
        }
    }

    for (const signal of INJECTION_SIGNALS) {
        if (draftLower.includes(signal.toLowerCase())) {
            violations.push({
                type: "prompt_injection_signal",
                message: `Draft contains potential prompt injection signal: "${signal}"`,
            });
        }
    }

    return violations;
}
