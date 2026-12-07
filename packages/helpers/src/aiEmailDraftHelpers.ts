import type { AiDraftStatus } from "./types/aiEmailTypes";

/**
 * AI Email Draft — pipeline status constants.
 * These are the intermediate statuses during which the draft is being
 * generated and is NOT yet ready for human review.
 */
export const AI_DRAFT_PIPELINE_STATUSES = [
    "pending",
    "classifying",
    "building_context",
    "generating",
    "validating",
    "regenerating",
] as const satisfies readonly AiDraftStatus[];

/**
 * Status transitions a user may make on an AI draft through the generic
 * update route (enforced server-side by the aiEmailDrafts `beforeUpdate`
 * `validateStatusTransition` hook). Pipeline-only statuses (classifying,
 * generating, sending_in_progress, ...) are absent, so users can never set
 * them. Self-transitions are allowed for resting statuses because the form
 * re-submits the current status on every save; `sending` and `regenerating`
 * have no self-transition so a re-submit cannot enqueue the job twice.
 * The only way to `sending` is from `approved`.
 */
export const AI_DRAFT_USER_TRANSITIONS: Readonly<Partial<Record<AiDraftStatus, readonly AiDraftStatus[]>>> = {
    classified: ["classified"],
    ready: ["ready", "approved", "rejected", "regenerating"],
    approved: ["approved", "sending", "rejected"],
    rejected: ["rejected", "approved"],
    failed: ["failed", "regenerating"],
    skipped: ["skipped"],
    sent: ["sent"],
};

// ---------------------------------------------------------------------------
// resolveInlineDraftBranch — pure branch-decision helper
// Determines what the inline embed should render based on draft pipeline state.
// ---------------------------------------------------------------------------

export type InlineDraftBranchResult =
    | { kind: "pending"; status: string | null }
    | { kind: "form"; showActions: boolean };

/**
 * Returns the display branch for the inline related-item embed.
 *
 * - No draft record yet → `{ kind: 'pending', status: null }`
 * - Draft is in a pipeline-processing status → `{ kind: 'pending', status: string }`
 * - Draft is terminal / actionable → `{ kind: 'form', showActions: boolean }`
 */
export function resolveInlineDraftBranch(
    existingValues: { status?: string } | null | undefined,
    customActions: unknown[] | null | undefined,
): InlineDraftBranchResult {
    if (!existingValues) {
        return { kind: "pending", status: null };
    }
    if (
        existingValues.status != null &&
        (AI_DRAFT_PIPELINE_STATUSES as readonly string[]).includes(existingValues.status)
    ) {
        return { kind: "pending", status: existingValues.status };
    }
    return { kind: "form", showActions: (customActions?.length ?? 0) > 0 };
}
