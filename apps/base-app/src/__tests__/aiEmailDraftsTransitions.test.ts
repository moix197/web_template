/**
 * M17 regression: the aiEmailDrafts approval gate is enforced server-side.
 *
 * Runs the real aiEmailDrafts beforeUpdate/afterUpdate hook config through the
 * hook engine (runConfigActions) the same way /api/update does. The DB read used
 * by validateStatusTransition is a DI mock returning the current draft.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob: vi.fn().mockResolvedValue(undefined) },
}));

const rateLimit = vi.hoisted(() => vi.fn());
vi.mock("@moix197/rate-limit/server", () => ({ rateLimit }));

import { runConfigActions } from "@moix197/helpers/server";
import aiEmailDrafts from "@/data/config/aiEmailDrafts";
import type { HookSideEffect } from "@moix197/server-helpers/src/hookEngineTypes";

const TENANT_ID = "64b000000000000000000001";
const DRAFT_ID = "64b0000000000000000000d1";

function makeDraft(overrides: Record<string, unknown> = {}) {
    return { _id: DRAFT_ID, tenantId: TENANT_ID, incomingEmailId: "64b0000000000000000000e1", status: "ready", ...overrides };
}

const user = { userTenant: { _id: "64b0000000000000000000u1", tenantId: { _id: TENANT_ID } } };

/** Simulates /api/update: beforeUpdate (with guard), then afterUpdate on the updated doc. */
async function updateDraftStatus(currentStatus: string, newStatus: string) {
    const getCb = vi.fn().mockResolvedValue(makeDraft({ status: currentStatus }));
    const before = await runConfigActions({
        config: aiEmailDrafts.forms.update.beforeUpdate,
        values: { status: newStatus, _id: DRAFT_ID, tenantId: TENANT_ID },
        changedFields: ["status"],
        user,
        getCb,
        models: {},
    });
    const after = await runConfigActions({
        config: aiEmailDrafts.forms.update.afterUpdate,
        values: makeDraft({ status: newStatus }),
        changedFields: ["status"],
        user,
        getCb,
        models: {},
        cb: vi.fn().mockResolvedValue({}),
        transactionCb: vi.fn().mockResolvedValue({}),
        broadcastCb: vi.fn(),
    });
    return { before, after, getCb };
}

beforeEach(() => {
    rateLimit.mockReset();
    rateLimit.mockResolvedValue({ allowed: true });
});

const sendJobs = (sideEffects: readonly HookSideEffect[]) =>
    sideEffects.filter((e) => e.type === "scheduleJob" && e.jobName === "AI_SEND_REPLY");

describe("aiEmailDrafts status transition guard", () => {
    it.each([
        ["ready", "sending"],
        ["failed", "sending"],
        ["rejected", "sending"],
        ["sending", "sending"],
        ["sent", "sending"],
        ["sending_in_progress", "sending"],
        ["regenerating", "regenerating"],
        ["ready", "sent"],
        ["ready", "generating"],
    ])("rejects %s -> %s before any hook side effect", async (from, to) => {
        const getCb = vi.fn().mockResolvedValue(makeDraft({ status: from }));
        await expect(
            runConfigActions({
                config: aiEmailDrafts.forms.update.beforeUpdate,
                values: { status: to, _id: DRAFT_ID, tenantId: TENANT_ID },
                changedFields: ["status"],
                user,
                getCb,
                models: {},
            }),
        ).rejects.toThrow("This draft status change is not allowed.");
    });

    it("looks up the current draft scoped to the caller's tenant", async () => {
        const { getCb } = await updateDraftStatus("approved", "sending");
        expect(getCb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "aiEmailDrafts",
                data: { _id: DRAFT_ID, tenantId: TENANT_ID },
            }),
        );
    });

    it("approved -> sending passes and enqueues exactly one AI_SEND_REPLY", async () => {
        const { after } = await updateDraftStatus("approved", "sending");
        expect(sendJobs(after.sideEffects)).toHaveLength(1);
    });

    it.each([
        ["ready", "approved"],
        ["rejected", "approved"],
        ["ready", "rejected"],
        ["approved", "rejected"],
        ["ready", "regenerating"],
        ["failed", "regenerating"],
        ["approved", "approved"],
        ["ready", "ready"],
    ])("allows %s -> %s", async (from, to) => {
        const { after } = await updateDraftStatus(from, to);
        expect(sendJobs(after.sideEffects)).toHaveLength(0);
    });

    it("regenerating clears the one-shot send claim", async () => {
        const { before } = await updateDraftStatus("ready", "regenerating");
        expect(before.resultValues).toEqual(expect.objectContaining({ sendClaimedAt: null, draftReply: null }));
    });

    it("non-status edits skip the guard (no DB lookup)", async () => {
        const getCb = vi.fn();
        await runConfigActions({
            config: aiEmailDrafts.forms.update.beforeUpdate,
            values: { editedReply: "hi", _id: DRAFT_ID, tenantId: TENANT_ID },
            changedFields: ["editedReply"],
            user,
            getCb,
            models: {},
        });
        expect(getCb).not.toHaveBeenCalled();
    });
});

describe("aiEmailDrafts regeneration rate limit (M18)", () => {
    it("consumes the caller's per-member regenerate bucket", async () => {
        await updateDraftStatus("ready", "regenerating");
        expect(rateLimit).toHaveBeenCalledTimes(1);
        expect(rateLimit).toHaveBeenCalledWith(
            expect.any(Request),
            expect.objectContaining({ prefix: "ai-draft-regenerate", key: user.userTenant._id, limit: 10, durable: true }),
        );
    });

    it("blocks the regeneration (and its side effects) when the limit is hit", async () => {
        rateLimit.mockRejectedValue(new Error("Rate limit exceeded. Retry after 60s."));
        const getCb = vi.fn().mockResolvedValue(makeDraft({ status: "ready" }));
        await expect(
            runConfigActions({
                config: aiEmailDrafts.forms.update.beforeUpdate,
                values: { status: "regenerating", _id: DRAFT_ID, tenantId: TENANT_ID },
                changedFields: ["status"],
                user,
                getCb,
                models: {},
            }),
        ).rejects.toThrow("Rate limit exceeded");
    });

    it("does not consume the bucket for other transitions or illegal regenerations", async () => {
        await updateDraftStatus("ready", "approved");
        const getCb = vi.fn().mockResolvedValue(makeDraft({ status: "regenerating" }));
        await expect(
            runConfigActions({
                config: aiEmailDrafts.forms.update.beforeUpdate,
                values: { status: "regenerating", _id: DRAFT_ID, tenantId: TENANT_ID },
                changedFields: ["status"],
                user,
                getCb,
                models: {},
            }),
        ).rejects.toThrow("not allowed");
        expect(rateLimit).not.toHaveBeenCalled();
    });
});
