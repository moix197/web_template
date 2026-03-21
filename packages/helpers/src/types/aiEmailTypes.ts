// =============================================
// AI EMAIL DRAFT STATUS
// For the AI email draft pipeline
// pending → classifying → classified → building_context → generating → validating → ready
//                                                                                  → failed (retriable)
//                                                                                  → skipped (terminal)
// ready → approved → sending → sent (terminal)
// ready → rejected (terminal)
// ready → regenerating → classifying → ... → ready
// approved → rejected (terminal)
// approved → sending → sent (terminal)
// =============================================
export const AiDraftStatusValues = [
    "pending",
    "classifying",
    "classified",
    "building_context",
    "generating",
    "validating",
    "ready",
    "approved",
    "sending",
    "sent",
    "regenerating",
    "rejected",
    "failed",
    "skipped",
] as const;
export type AiDraftStatus = (typeof AiDraftStatusValues)[number];

// =============================================
// AI EMAIL INTENT VALUES
// Intent categories the classifier can assign
// =============================================
export const AiIntentValues = [
    "inquiry",
    "booking_request",
    "cancellation",
    "complaint",
    "payment_question",
    "rescheduling",
    "feedback",
    "follow_up",
    "vendor_outreach",
    "spam",
    "calendar_invite",
    "newsletter",
    "unrelated",
    "unknown",
] as const;
export type AiIntent = (typeof AiIntentValues)[number];

// =============================================
// AI DRAFT STATUS HELPERS
// Dedicated helpers — do NOT mix with universal status helpers.
// AI intermediate states don't fit isActiveStatus / isTerminalStatus semantics.
// =============================================

/** Status is final — no further processing will occur */
export function isAiDraftTerminal(status: AiDraftStatus): boolean {
    return status === "sent" || status === "rejected" || status === "skipped";
}

/** Status is an intermediate pipeline step — processing is in progress */
export function isAiDraftIntermediate(status: AiDraftStatus): boolean {
    return (
        status === "classifying" ||
        status === "building_context" ||
        status === "generating" ||
        status === "validating" ||
        status === "regenerating" ||
        status === "sending"
    );
}

/** Draft is ready for human review/action */
export function isAiDraftActionable(status: AiDraftStatus): boolean {
    return status === "ready";
}
