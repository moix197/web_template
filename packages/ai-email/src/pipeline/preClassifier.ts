import type { AiIntent } from "@moix197/helpers";

export interface PreClassifyInput {
    from: string;
    subject: string;
    contentTypes: string[];
    listUnsubscribe?: string;
    listId?: string;
}

export interface PreClassifyResult {
    intent: AiIntent;
    confidence: number;
    preClassified: true;
    rule: string;
}

const NOREPLY_PATTERN = /^no-?reply@|^notifications?@/i;

export function preClassify(input: PreClassifyInput): PreClassifyResult | null {
    if (input.contentTypes.includes("text/calendar")) {
        return { intent: "calendar_invite", confidence: 0.95, preClassified: true, rule: "content_type_calendar" };
    }

    if (input.listUnsubscribe || input.listId) {
        return { intent: "newsletter", confidence: 0.90, preClassified: true, rule: "list_header" };
    }

    if (NOREPLY_PATTERN.test(input.from)) {
        return { intent: "newsletter", confidence: 0.80, preClassified: true, rule: "noreply_sender" };
    }

    return null;
}
