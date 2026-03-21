import { describe, it, expect } from "vitest";

/**
 * Tests the aiEmailDrafts hook configuration structure.
 *
 * These tests verify the config shape and conditions — not the hook engine itself
 * (that lives in addValuesFromConfig). They ensure that the hooks are wired correctly
 * so that the approval/reject/regenerate/send flows trigger the right side effects.
 */

// Import the config directly (it only uses FaRobot icon, no server deps)
// We need the default export
import aiEmailDrafts from "../../../../apps/base-app/src/data/config/aiEmailDrafts";

const beforeUpdateHooks = aiEmailDrafts.forms.update.beforeUpdate;
const afterUpdateHooks = aiEmailDrafts.forms.update.afterUpdate;

// ─── Helper ───────────────────────────────────────────────────────────────────

function findHook(hooks: any[], condition: { path: string; equals: string }) {
    return hooks.filter(
        (h: any) => h.condition?.path === condition.path && h.condition?.equals === condition.equals,
    );
}

function findHooksByType(hooks: any[], type: string) {
    return hooks.filter((h: any) => h.type === type);
}

// ─── beforeUpdate hooks ───────────────────────────────────────────────────────

describe("aiEmailDrafts beforeUpdate hooks", () => {
    it("has exactly 2 beforeUpdate hooks", () => {
        expect(beforeUpdateHooks).toHaveLength(2);
    });

    describe("approve hook (status === approved)", () => {
        const approveHooks = findHook(beforeUpdateHooks, { path: "status", equals: "approved" });

        it("exists and is an addValue hook", () => {
            expect(approveHooks).toHaveLength(1);
            expect(approveHooks[0].type).toBe("addValue");
        });

        it("triggers only on status field changes", () => {
            expect(approveHooks[0].triggerFields).toEqual(["status"]);
        });

        it("sets approvedBy from userTenant._id", () => {
            expect(approveHooks[0].userValues).toEqual(
                expect.objectContaining({ approvedBy: "userTenant._id" }),
            );
        });

        it("sets approvedAt via 'now' rule", () => {
            expect(approveHooks[0].modifiedValues).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ name: "approvedAt", rule: "now" }),
                ]),
            );
        });
    });

    describe("regenerate hook (status === regenerating)", () => {
        const regenHooks = findHook(beforeUpdateHooks, { path: "status", equals: "regenerating" });

        it("exists and is an addValue hook", () => {
            expect(regenHooks).toHaveLength(1);
            expect(regenHooks[0].type).toBe("addValue");
        });

        it("triggers only on status field changes", () => {
            expect(regenHooks[0].triggerFields).toEqual(["status"]);
        });

        it("clears all draft fields to null", () => {
            const nullFields = [
                "draftReply",
                "summary",
                "confidenceScore",
                "suggestedActions",
                "policyViolations",
                "editedReply",
                "approvedBy",
                "approvedAt",
                "errorMessage",
            ];
            for (const field of nullFields) {
                expect(regenHooks[0].staticValues[field]).toBeNull();
            }
        });
    });

    describe("no-op on non-status changes", () => {
        it("all beforeUpdate hooks require triggerFields: ['status']", () => {
            for (const hook of beforeUpdateHooks) {
                expect(hook.triggerFields).toEqual(["status"]);
            }
        });

        it("no hook fires without a condition on status path", () => {
            for (const hook of beforeUpdateHooks) {
                expect(hook.condition).toBeDefined();
                expect(hook.condition.path).toBe("status");
            }
        });
    });
});

// ─── afterUpdate hooks ────────────────────────────────────────────────────────

describe("aiEmailDrafts afterUpdate hooks", () => {
    it("has exactly 5 afterUpdate hooks", () => {
        expect(afterUpdateHooks).toHaveLength(5);
    });

    describe("send hook (status === sending)", () => {
        const sendHooks = findHook(afterUpdateHooks, { path: "status", equals: "sending" });

        it("exists and is a scheduleJob hook", () => {
            expect(sendHooks).toHaveLength(1);
            expect(sendHooks[0].type).toBe("scheduleJob");
        });

        it("triggers only on status field changes", () => {
            expect(sendHooks[0].triggerFields).toEqual(["status"]);
        });

        it("enqueues AI_SEND_REPLY job", () => {
            expect(sendHooks[0].jobName).toBe("AI_SEND_REPLY");
            expect(sendHooks[0].queueName).toBe("AI_PIPELINE");
        });

        it("uses draft _id as jobId for deduplication", () => {
            expect(sendHooks[0].jobId).toBe("ai_send_reply_{_id}");
        });

        it("passes draftId, tenantId, incomingEmailId, integrationId via insertedItemValues", () => {
            const ivs = sendHooks[0].data.insertedItemValues;
            expect(ivs).toEqual(
                expect.objectContaining({
                    draftId: "_id",
                    tenantId: "tenantId",
                    incomingEmailId: "incomingEmailId",
                    integrationId: "integrationId",
                }),
            );
        });
    });

    describe("regenerate hook (status === regenerating)", () => {
        const regenHooks = findHook(afterUpdateHooks, { path: "status", equals: "regenerating" });

        it("exists and is a scheduleJob hook", () => {
            expect(regenHooks).toHaveLength(1);
            expect(regenHooks[0].type).toBe("scheduleJob");
        });

        it("enqueues AI_CLASSIFY job to re-run full pipeline", () => {
            expect(regenHooks[0].jobName).toBe("AI_CLASSIFY");
        });

        it("uses reclassify prefix in jobId to avoid collision with initial classify", () => {
            expect(regenHooks[0].jobId).toBe("ai_reclassify_{incomingEmailId}");
        });
    });

    describe("status sync hook (updateItem)", () => {
        const updateItemHooks = findHooksByType(afterUpdateHooks, "updateItem");

        it("has exactly one updateItem hook", () => {
            expect(updateItemHooks).toHaveLength(1);
        });

        it("syncs status to incomingEmails.aiDraftStatus", () => {
            const hook = updateItemHooks[0];
            expect(hook.category).toBe("incomingEmails");
            expect(hook.insertedItemValues).toEqual(
                expect.objectContaining({ aiDraftStatus: "status" }),
            );
        });

        it("triggers on any status field change (no specific condition)", () => {
            expect(updateItemHooks[0].triggerFields).toEqual(["status"]);
            expect(updateItemHooks[0].condition).toBeUndefined();
        });

        it("filters by incomingEmailId", () => {
            expect(updateItemHooks[0].filter).toEqual({ _id: "incomingEmailId" });
        });
    });

    describe("broadcastRefetch hooks", () => {
        const broadcastHooks = findHooksByType(afterUpdateHooks, "broadcastRefetch");

        it("has exactly 2 broadcastRefetch hooks (aiEmailDrafts + incomingEmails)", () => {
            expect(broadcastHooks).toHaveLength(2);
        });

        it("broadcasts refetch for aiEmailDrafts", () => {
            expect(broadcastHooks.some((h: any) => h.category === "aiEmailDrafts")).toBe(true);
        });

        it("broadcasts refetch for incomingEmails (Issue F fix)", () => {
            expect(broadcastHooks.some((h: any) => h.category === "incomingEmails")).toBe(true);
        });

        it("all broadcastRefetch hooks trigger on status changes", () => {
            for (const hook of broadcastHooks) {
                expect(hook.triggerFields).toEqual(["status"]);
            }
        });
    });

    describe("all afterUpdate hooks use triggerFields: ['status']", () => {
        it("no afterUpdate hook fires without a status trigger", () => {
            for (const hook of afterUpdateHooks) {
                expect(hook.triggerFields).toEqual(["status"]);
            }
        });
    });
});

// ─── Status flow coverage ─────────────────────────────────────────────────────

describe("status flow coverage", () => {
    it("approve flow: no beforeUpdate hook for 'sending' (no field changes needed)", () => {
        const sendingBefore = findHook(beforeUpdateHooks, { path: "status", equals: "sending" });
        expect(sendingBefore).toHaveLength(0);
    });

    it("reject flow: no hooks fire for 'rejected' (status sync + broadcast handled by generic afterUpdate hooks)", () => {
        const rejectedBefore = findHook(beforeUpdateHooks, { path: "status", equals: "rejected" });
        expect(rejectedBefore).toHaveLength(0);
        // Generic afterUpdate hooks (updateItem, broadcastRefetch) handle status sync
    });

    it("config includes related section pointing to incomingEmails", () => {
        const related = aiEmailDrafts.forms.update.related;
        expect(related).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    name: "incomingEmails",
                    relatedValue: "_id",
                    passedValue: "incomingEmailId",
                }),
            ]),
        );
    });
});
