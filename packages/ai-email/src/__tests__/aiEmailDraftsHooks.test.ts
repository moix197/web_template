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

/** The hook fields these tests read; every other key is checked via toEqual/objectContaining. */
interface HookShape {
    type?: string;
    condition?: { path?: string; equals?: unknown };
    triggerFields?: readonly string[];
    category?: string;
    field?: string;
    lookupFilter?: unknown;
    allowedTransitions?: Readonly<Record<string, readonly string[] | undefined>>;
    staticValues?: Record<string, unknown>;
    data?: { insertedItemValues?: unknown };
    [key: string]: unknown;
}

const beforeUpdateHooks: readonly HookShape[] = aiEmailDrafts.forms.update.beforeUpdate;
const afterUpdateHooks: readonly HookShape[] = aiEmailDrafts.forms.update.afterUpdate;

// ─── Helper ───────────────────────────────────────────────────────────────────

function findHook(hooks: readonly HookShape[], condition: { path: string; equals: string }) {
    return hooks.filter(
        (h) => h.condition?.path === condition.path && h.condition?.equals === condition.equals,
    );
}

function findHooksByType(hooks: readonly HookShape[], type: string) {
    return hooks.filter((h) => h.type === type);
}

// ─── beforeUpdate hooks ───────────────────────────────────────────────────────

describe("aiEmailDrafts beforeUpdate hooks", () => {
    it("has exactly 4 beforeUpdate hooks", () => {
        expect(beforeUpdateHooks).toHaveLength(4);
    });

    describe("regeneration rate limit", () => {
        const limitHooks = findHooksByType(beforeUpdateHooks, "rateLimit");

        it("limits regenerating per member, right after the transition guard", () => {
            expect(limitHooks).toHaveLength(1);
            expect(beforeUpdateHooks[1]).toBe(limitHooks[0]);
            expect(limitHooks[0]).toEqual(
                expect.objectContaining({
                    condition: { path: "status", equals: "regenerating" },
                    keyFrom: "userTenant._id",
                    prefix: "ai-draft-regenerate",
                }),
            );
            expect(limitHooks[0]!.limit).toBeGreaterThan(0);
            expect(limitHooks[0]!.windowMs).toBeGreaterThan(0);
        });
    });

    describe("status transition guard", () => {
        const guard = beforeUpdateHooks[0]!;

        it("is the first beforeUpdate hook and validates status transitions", () => {
            expect(guard.type).toBe("validateStatusTransition");
            expect(guard.triggerFields).toEqual(["status"]);
            expect(guard.field).toBe("status");
        });

        it("looks up the draft by _id and tenantId", () => {
            expect(guard.lookupFilter).toEqual({ _id: "_id", tenantId: "tenantId" });
        });

        it("only allows sending from approved", () => {
            const fromStates = Object.entries(guard.allowedTransitions ?? {})
                .filter(([, to]) => to?.includes("sending"))
                .map(([from]) => from);
            expect(fromStates).toEqual(["approved"]);
        });

        it("never allows sending or regenerating as a self-transition", () => {
            expect(guard.allowedTransitions).toBeDefined();
            expect(guard.allowedTransitions?.sending).toBeUndefined();
            expect(guard.allowedTransitions?.regenerating).toBeUndefined();
        });
    });

    describe("approve hook (status === approved)", () => {
        const approveHooks = findHook(beforeUpdateHooks, { path: "status", equals: "approved" });

        it("exists and is an addValue hook", () => {
            expect(approveHooks).toHaveLength(1);
            expect(approveHooks[0]!.type).toBe("addValue");
        });

        it("triggers only on status field changes", () => {
            expect(approveHooks[0]!.triggerFields).toEqual(["status"]);
        });

        it("sets approvedBy from userTenant._id", () => {
            expect(approveHooks[0]!.userValues).toEqual(
                expect.objectContaining({ approvedBy: "userTenant._id" }),
            );
        });

        it("sets approvedAt via 'now' rule", () => {
            expect(approveHooks[0]!.modifiedValues).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ name: "approvedAt", rule: "now" }),
                ]),
            );
        });
    });

    describe("regenerate hook (status === regenerating)", () => {
        const regenHooks = findHook(beforeUpdateHooks, { path: "status", equals: "regenerating" })
            .filter((h) => h.type !== "rateLimit");

        it("exists and is an addValue hook", () => {
            expect(regenHooks).toHaveLength(1);
            expect(regenHooks[0]!.type).toBe("addValue");
        });

        it("triggers only on status field changes", () => {
            expect(regenHooks[0]!.triggerFields).toEqual(["status"]);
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
                "sendClaimedAt",
            ];
            for (const field of nullFields) {
                expect(regenHooks[0]!.staticValues?.[field]).toBeNull();
            }
        });

        it("resets the cross-stage stalled-retry counter", () => {
            expect(regenHooks[0]!.staticValues?.totalRetryCount).toBe(0);
        });
    });

    describe("no-op on non-status changes", () => {
        it("all beforeUpdate hooks require triggerFields: ['status']", () => {
            for (const hook of beforeUpdateHooks) {
                expect(hook.triggerFields).toEqual(["status"]);
            }
        });

        it("no value hook fires without a condition on status path", () => {
            for (const hook of beforeUpdateHooks.filter((h) => h.type !== "validateStatusTransition")) {
                expect(hook.condition).toBeDefined();
                expect(hook.condition?.path).toBe("status");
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
            expect(sendHooks[0]!.type).toBe("scheduleJob");
        });

        it("triggers only on status field changes", () => {
            expect(sendHooks[0]!.triggerFields).toEqual(["status"]);
        });

        it("enqueues AI_SEND_REPLY job", () => {
            expect(sendHooks[0]!.jobName).toBe("AI_SEND_REPLY");
            expect(sendHooks[0]!.queueName).toBe("ai_pipeline");
        });

        it("passes draftId, tenantId, incomingEmailId, integrationId via insertedItemValues", () => {
            const ivs = sendHooks[0]!.data?.insertedItemValues;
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
            expect(regenHooks[0]!.type).toBe("scheduleJob");
        });

        it("enqueues AI_GENERATE_DRAFT job (context snapshot already exists on regenerating draft)", () => {
            expect(regenHooks[0]!.jobName).toBe("AI_GENERATE_DRAFT");
        });
    });

    describe("status sync hook (updateItem)", () => {
        const updateItemHooks = findHooksByType(afterUpdateHooks, "updateItem");

        it("has exactly one updateItem hook", () => {
            expect(updateItemHooks).toHaveLength(1);
        });

        it("syncs status to incomingEmails.aiDraftStatus", () => {
            const hook = updateItemHooks[0]!;
            expect(hook.category).toBe("incomingEmails");
            expect(hook.insertedItemValues).toEqual(
                expect.objectContaining({ aiDraftStatus: "status" }),
            );
        });

        it("triggers on any status field change (no specific condition)", () => {
            expect(updateItemHooks[0]!.triggerFields).toEqual(["status"]);
            expect(updateItemHooks[0]!.condition).toBeUndefined();
        });

        it("filters by incomingEmailId", () => {
            expect(updateItemHooks[0]!.filter).toEqual({ _id: "incomingEmailId" });
        });
    });

    describe("broadcastRefetch hooks", () => {
        const broadcastHooks = findHooksByType(afterUpdateHooks, "broadcastRefetch");

        it("has exactly 2 broadcastRefetch hooks (aiEmailDrafts + incomingEmails)", () => {
            expect(broadcastHooks).toHaveLength(2);
        });

        it("broadcasts refetch for aiEmailDrafts", () => {
            expect(broadcastHooks.some((h) => h.category === "aiEmailDrafts")).toBe(true);
        });

        it("broadcasts refetch for incomingEmails (Issue F fix)", () => {
            expect(broadcastHooks.some((h) => h.category === "incomingEmails")).toBe(true);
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
