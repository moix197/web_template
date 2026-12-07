import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Mock } from "vitest";
import type { IncomingEmail } from "@moix197/email-integrations";
import type { AiEmailDraft } from "../types";
import { discardedEmailCleanup, type DiscardedEmailCleanupDeps } from "../cleanup/discardedEmailCleanup";

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Partial stored docs: the sweep only reads `_id` and `tenantId`.
function makeEmail(overrides?: Partial<IncomingEmail>) {
    return {
        _id: { toString: () => String(overrides?._id ?? "email-1") },
        tenantId: overrides?.tenantId ?? "tenant-1",
        mailboxFolder: "discarded",
        aiDraftStatus: "skipped",
        receivedAt: new Date("2025-01-01"),
        ...overrides,
    };
}

function makeDraft(overrides?: Partial<AiEmailDraft>) {
    return {
        _id: { toString: () => String(overrides?._id ?? "draft-1") },
        incomingEmailId: overrides?.incomingEmailId ?? "email-1",
        tenantId: overrides?.tenantId ?? "tenant-1",
        ...overrides,
    };
}

type TestDeps = Omit<DiscardedEmailCleanupDeps, "getDataFromDb" | "deleteItemFromDb"> & {
    getDataFromDb: Mock;
    deleteItemFromDb: Mock;
};

function makeDeps(overrides?: Partial<TestDeps>): TestDeps {
    return {
        getDataFromDb: vi.fn().mockResolvedValue([]),
        deleteItemFromDb: vi.fn().mockResolvedValue(undefined),
        models: { incomingEmails: {}, aiEmailDrafts: {} },
        ...overrides,
    };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("discardedEmailCleanup", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2025-06-15T12:00:00Z"));
        // Clear env vars before each test
        delete process.env.DISCARD_EMAIL_RETENTION_DAYS;
        delete process.env.DISCARD_CLEANUP_BATCH_SIZE;
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("logs and returns when no old emails found", async () => {
        const deps = makeDeps();
        const logSpy = vi.spyOn(console, "log");

        await discardedEmailCleanup(deps);

        expect(logSpy).toHaveBeenCalledWith("[DiscardedEmailCleanup] No old discarded emails to clean up");
        expect(deps.deleteItemFromDb).not.toHaveBeenCalled();
        logSpy.mockRestore();
    });

    it("deletes emails and their drafts (drafts before parents)", async () => {
        const email1 = makeEmail({ _id: "e1" });
        const email2 = makeEmail({ _id: "e2", tenantId: "tenant-2" });
        const draft1 = makeDraft({ _id: "d1", incomingEmailId: "e1" });
        const draft2 = makeDraft({ _id: "d2", incomingEmailId: "e2", tenantId: "tenant-2" });

        const getDataFromDb = vi.fn()
            .mockResolvedValueOnce([email1, email2])   // old emails query
            .mockResolvedValueOnce([draft1])            // drafts for e1
            .mockResolvedValueOnce([draft2]);           // drafts for e2

        const deps = makeDeps({ getDataFromDb });

        await discardedEmailCleanup(deps);

        // 4 deletes: d1, e1, d2, e2
        expect(deps.deleteItemFromDb).toHaveBeenCalledTimes(4);

        // Drafts deleted before their parent emails
        const calls = deps.deleteItemFromDb.mock.calls;
        expect(calls[0][0]).toEqual(expect.objectContaining({ id: "d1", category: "aiEmailDrafts" }));
        expect(calls[1][0]).toEqual(expect.objectContaining({ id: "e1", category: "incomingEmails" }));
        expect(calls[2][0]).toEqual(expect.objectContaining({ id: "d2", category: "aiEmailDrafts" }));
        expect(calls[3][0]).toEqual(expect.objectContaining({ id: "e2", category: "incomingEmails" }));
    });

    it("skips parent email when draft deletion fails", async () => {
        const email = makeEmail({ _id: "e1" });
        const draft = makeDraft({ _id: "d1", incomingEmailId: "e1" });

        const getDataFromDb = vi.fn()
            .mockResolvedValueOnce([email])
            .mockResolvedValueOnce([draft]);

        const deleteItemFromDb = vi.fn().mockRejectedValueOnce(new Error("draft delete failed"));
        const warnSpy = vi.spyOn(console, "warn");

        const deps = makeDeps({ getDataFromDb, deleteItemFromDb });

        await discardedEmailCleanup(deps);

        // Draft delete attempted, parent NOT deleted
        expect(deleteItemFromDb).toHaveBeenCalledTimes(1);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("Failed to delete draft"));
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("Skipping email e1 deletion"));
        warnSpy.mockRestore();
    });

    it("continues to next email when email deletion fails", async () => {
        const email1 = makeEmail({ _id: "e1" });
        const email2 = makeEmail({ _id: "e2" });

        const getDataFromDb = vi.fn()
            .mockResolvedValueOnce([email1, email2])
            .mockResolvedValueOnce([])     // no drafts for e1
            .mockResolvedValueOnce([]);    // no drafts for e2

        const deleteItemFromDb = vi.fn()
            .mockRejectedValueOnce(new Error("email delete failed"))  // e1 fails
            .mockResolvedValueOnce(undefined);                        // e2 succeeds

        const warnSpy = vi.spyOn(console, "warn");
        const deps = makeDeps({ getDataFromDb, deleteItemFromDb });

        await discardedEmailCleanup(deps);

        // Both emails attempted
        expect(deleteItemFromDb).toHaveBeenCalledTimes(2);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("Cleanup failed for email e1"));
        warnSpy.mockRestore();
    });

    it("respects DISCARD_EMAIL_RETENTION_DAYS env var", async () => {
        process.env.DISCARD_EMAIL_RETENTION_DAYS = "7";
        const deps = makeDeps();

        await discardedEmailCleanup(deps);

        const queryArgs = deps.getDataFromDb.mock.calls[0][0];
        const expectedCutoff = new Date("2025-06-15T12:00:00Z").getTime() - 7 * 24 * 60 * 60 * 1000;
        expect(queryArgs.data.receivedAt.$lt.getTime()).toBe(expectedCutoff);
    });

    it("respects DISCARD_CLEANUP_BATCH_SIZE env var", async () => {
        process.env.DISCARD_CLEANUP_BATCH_SIZE = "50";
        const deps = makeDeps();

        await discardedEmailCleanup(deps);

        const queryArgs = deps.getDataFromDb.mock.calls[0][0];
        expect(queryArgs.limit).toBe(50);
    });

    it("defaults retention to 1 day when env var not set", async () => {
        const deps = makeDeps();

        await discardedEmailCleanup(deps);

        const queryArgs = deps.getDataFromDb.mock.calls[0][0];
        const expectedCutoff = new Date("2025-06-15T12:00:00Z").getTime() - 1 * 24 * 60 * 60 * 1000;
        expect(queryArgs.data.receivedAt.$lt.getTime()).toBe(expectedCutoff);
    });

    it("sorts oldest first (receivedAt ascending)", async () => {
        const deps = makeDeps();

        await discardedEmailCleanup(deps);

        const queryArgs = deps.getDataFromDb.mock.calls[0][0];
        expect(queryArgs.sort).toEqual({ receivedAt: 1 });
    });

    it("only targets terminal aiDraftStatus values", async () => {
        const deps = makeDeps();

        await discardedEmailCleanup(deps);

        const queryArgs = deps.getDataFromDb.mock.calls[0][0];
        expect(queryArgs.data.aiDraftStatus).toEqual({ $in: ["sent", "rejected", "failed", "skipped"] });
    });

    it("never targets intermediate (active pipeline) statuses, a missing status or the invalid 'completed'", async () => {
        const deps = makeDeps();

        await discardedEmailCleanup(deps);

        const targeted: string[] = deps.getDataFromDb.mock.calls[0][0].data.aiDraftStatus.$in;
        for (const status of ["pending", "classifying", "generating", "sending", "sending_in_progress", "regenerating", "ready", "approved"]) {
            expect(targeted).not.toContain(status);
        }
        expect(targeted).not.toContain(null);
        expect(targeted).not.toContain("completed");
    });

    it("handles cross-tenant emails correctly", async () => {
        const email1 = makeEmail({ _id: "e1", tenantId: "tenant-A" });
        const email2 = makeEmail({ _id: "e2", tenantId: "tenant-B" });

        const getDataFromDb = vi.fn()
            .mockResolvedValueOnce([email1, email2])
            .mockResolvedValueOnce([])   // no drafts for e1
            .mockResolvedValueOnce([]);  // no drafts for e2

        const deps = makeDeps({ getDataFromDb });

        await discardedEmailCleanup(deps);

        // Both emails processed — no tenantId filter in the initial query
        const queryArgs = deps.getDataFromDb.mock.calls[0][0];
        expect(queryArgs.data.tenantId).toBeUndefined();

        // Both deleted, each pinned to its own tenant
        expect(deps.deleteItemFromDb).toHaveBeenCalledTimes(2);
        const calls = vi.mocked(deps.deleteItemFromDb).mock.calls.map(([a]) => a);
        expect(calls).toEqual([
            expect.objectContaining({ id: "e1", filterValues: { tenantId: "tenant-A" } }),
            expect.objectContaining({ id: "e2", filterValues: { tenantId: "tenant-B" } }),
        ]);
    });

    it("pins draft deletes to the swept email's tenant", async () => {
        const email = makeEmail({ _id: "e1", tenantId: "tenant-A" });
        const draft = makeDraft({ _id: "d1", incomingEmailId: "e1", tenantId: "tenant-A" });
        const getDataFromDb = vi.fn().mockResolvedValueOnce([email]).mockResolvedValueOnce([draft]);
        const deps = makeDeps({ getDataFromDb });

        await discardedEmailCleanup(deps);

        expect(deps.deleteItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ id: "d1", category: "aiEmailDrafts", filterValues: { tenantId: "tenant-A" } }),
        );
    });
});
