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
    "sending_in_progress",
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
        status === "sending" ||
        status === "sending_in_progress"
    );
}

/** Draft is ready for human review/action */
export function isAiDraftActionable(status: AiDraftStatus): boolean {
    return status === "ready";
}

// =============================================
// PIPELINE-STAGE GUARD HELPERS
// Used by the orchestrator to prevent re-processing drafts
// that have already progressed past a given pipeline stage.
// =============================================

/** Draft has progressed past classification — should not be re-classified */
export function isAiDraftPastClassification(status: AiDraftStatus): boolean {
    // "regenerating" excluded — it's a valid re-entry point
    return !["pending", "classifying", "failed", "regenerating"].includes(status);
}

/** Draft has progressed past context build — should not rebuild context */
export function isAiDraftPastContextBuild(status: AiDraftStatus): boolean {
    return ["generating", "validating", "ready", "approved", "sending", "sending_in_progress", "sent", "rejected", "failed", "skipped"].includes(status);
}

/** Draft has progressed past generation — should not regenerate */
export function isAiDraftPastGeneration(status: AiDraftStatus): boolean {
    return ["validating", "ready", "approved", "sending", "sending_in_progress", "sent", "rejected", "failed", "skipped"].includes(status);
}

/** Draft has progressed past validation — should not revalidate */
export function isAiDraftPastValidation(status: AiDraftStatus): boolean {
    return ["ready", "approved", "sending", "sending_in_progress", "sent", "rejected", "failed", "skipped"].includes(status);
}
