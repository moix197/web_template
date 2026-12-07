import type { GetDataFromDbFn, IncomingEmail, ModelRegistry } from "@moix197/email-integrations";
import { getErrorField } from "@moix197/email-integrations";
import { AiDraftStatusValues, isAiDraftTerminal, isTerminalStatus } from "@moix197/helpers";
import type { AiEmailDraft, DeleteItemFromDbFn } from "../types";

/**
 * Draft statuses whose email may be purged: the pipeline is done with it
 * (sent / rejected / skipped, or failed). Intermediate statuses (an active
 * pipeline) and a missing status are never purged.
 */
export const PURGEABLE_AI_DRAFT_STATUSES = AiDraftStatusValues.filter(
    (status) => isAiDraftTerminal(status) || isTerminalStatus(status),
);

export interface DiscardedEmailCleanupDeps {
    getDataFromDb: GetDataFromDbFn;
    deleteItemFromDb: DeleteItemFromDbFn;
    models: ModelRegistry;
}

export async function discardedEmailCleanup(deps: DiscardedEmailCleanupDeps): Promise<void> {
    const retentionDays = parseInt(process.env.DISCARD_EMAIL_RETENTION_DAYS ?? "1", 10);
    const batchSize = parseInt(process.env.DISCARD_CLEANUP_BATCH_SIZE ?? "100", 10);
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

    // Cross-tenant query — intentional for system-level cleanup.
    // Uses dedicated index: { mailboxFolder: 1, aiDraftStatus: 1, receivedAt: 1 }
    // Only deletes emails with terminal aiDraftStatus to avoid race with active pipeline (H4).
    const oldEmails = (await deps.getDataFromDb<IncomingEmail>({
        category: "incomingEmails",
        data: {
            mailboxFolder: "discarded",
            aiDraftStatus: { $in: PURGEABLE_AI_DRAFT_STATUSES },
            receivedAt: { $lt: cutoff },
        },
        models: deps.models,
        limit: batchSize,
        sort: { receivedAt: 1 },  // Oldest first for consistent forward progress (M6)
    })) ?? [];

    if (!oldEmails.length) {
        console.log("[DiscardedEmailCleanup] No old discarded emails to clean up");
        return;
    }

    console.log(`[DiscardedEmailCleanup] Cleaning up ${oldEmails.length} discarded email(s), retention: ${retentionDays}d`);

    for (const email of oldEmails) {
        const emailId = email._id.toString();
        try {
            // Delete child drafts first
            const drafts = (await deps.getDataFromDb<AiEmailDraft>({
                category: "aiEmailDrafts",
                data: { incomingEmailId: emailId, tenantId: email.tenantId },
                models: deps.models,
            })) ?? [];

            let allDraftsDeleted = true;
            for (const draft of drafts) {
                try {
                    await deps.deleteItemFromDb({ id: draft._id.toString(), category: "aiEmailDrafts", models: deps.models, filterValues: { tenantId: email.tenantId } });
                } catch (draftErr) {
                    console.warn(`[DiscardedEmailCleanup] Failed to delete draft ${draft._id} for email ${emailId}: ${getErrorField(draftErr, "message")}`);
                    allDraftsDeleted = false;
                }
            }

            // Only delete parent email if ALL child drafts were deleted (M5 — no orphaned refs)
            if (allDraftsDeleted) {
                // Cross-tenant sweep: each delete is pinned to the swept document's own tenant.
                await deps.deleteItemFromDb({ id: emailId, category: "incomingEmails", models: deps.models, filterValues: { tenantId: email.tenantId } });
            } else {
                console.warn(`[DiscardedEmailCleanup] Skipping email ${emailId} deletion — some drafts failed to delete`);
            }
        } catch (err) {
            console.warn(`[DiscardedEmailCleanup] Cleanup failed for email ${emailId}: ${getErrorField(err, "message")}`);
        }
    }
}
