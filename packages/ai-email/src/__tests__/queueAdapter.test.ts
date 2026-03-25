import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Module mocks ─────────────────────────────────────────────────────────────

const addJob = vi.hoisted(() => vi.fn());
vi.mock("@moix197/queue/server", () => ({
    QueueManager: { addJob },
    QUEUE_NAMES: { AI_PIPELINE: "AI_PIPELINE" },
    getRedisConnection: vi.fn(),
    releaseTenantSlot: vi.fn(),
}));

import {
    enqueueAiClassify,
    enqueueAiBuildContext,
    enqueueAiGenerateDraft,
    enqueueAiValidate,
    enqueueAiSendReply,
} from "../queueAdapter";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BASE_PARAMS = {
    incomingEmailId: "email_123",
    tenantId: "tenant_456",
    integrationId: "int_789",
    draftId: "draft_abc",
};

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-25T12:00:00Z"));
    addJob.mockReset();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("enqueueAiClassify", () => {
    it("enqueues AI_CLASSIFY with correct data and options", async () => {
        await enqueueAiClassify(BASE_PARAMS);

        expect(addJob).toHaveBeenCalledWith(
            "AI_PIPELINE",
            "AI_CLASSIFY",
            expect.objectContaining({ type: "AI_CLASSIFY", incomingEmailId: "email_123" }),
            expect.objectContaining({
                jobId: expect.stringContaining("ai_classify_email_123_"),
                attempts: 4,
                backoff: { type: "exponential", delay: 15000 },
            }),
        );
    });

    it("produces unique jobId on successive calls (regression: BullMQ dedup)", async () => {
        await enqueueAiClassify(BASE_PARAMS);
        vi.advanceTimersByTime(1);
        await enqueueAiClassify(BASE_PARAMS);

        const firstJobId = addJob.mock.calls[0][3].jobId;
        const secondJobId = addJob.mock.calls[1][3].jobId;
        expect(firstJobId).not.toBe(secondJobId);
    });
});

describe("enqueueAiBuildContext", () => {
    it("enqueues AI_BUILD_CONTEXT with correct data", async () => {
        await enqueueAiBuildContext(BASE_PARAMS);

        expect(addJob).toHaveBeenCalledWith(
            "AI_PIPELINE",
            "AI_BUILD_CONTEXT",
            expect.objectContaining({ type: "AI_BUILD_CONTEXT", incomingEmailId: "email_123" }),
            expect.objectContaining({
                jobId: expect.stringContaining("ai_build_context_email_123_"),
            }),
        );
    });

    it("produces unique jobId on successive calls", async () => {
        await enqueueAiBuildContext(BASE_PARAMS);
        vi.advanceTimersByTime(1);
        await enqueueAiBuildContext(BASE_PARAMS);

        expect(addJob.mock.calls[0][3].jobId).not.toBe(addJob.mock.calls[1][3].jobId);
    });
});

describe("enqueueAiGenerateDraft", () => {
    it("enqueues AI_GENERATE_DRAFT with correct data", async () => {
        await enqueueAiGenerateDraft(BASE_PARAMS);

        expect(addJob).toHaveBeenCalledWith(
            "AI_PIPELINE",
            "AI_GENERATE_DRAFT",
            expect.objectContaining({ type: "AI_GENERATE_DRAFT", draftId: "draft_abc" }),
            expect.objectContaining({
                jobId: expect.stringContaining("ai_generate_draft_email_123_"),
            }),
        );
    });

    it("produces unique jobId on successive calls", async () => {
        await enqueueAiGenerateDraft(BASE_PARAMS);
        vi.advanceTimersByTime(1);
        await enqueueAiGenerateDraft(BASE_PARAMS);

        expect(addJob.mock.calls[0][3].jobId).not.toBe(addJob.mock.calls[1][3].jobId);
    });
});

describe("enqueueAiValidate", () => {
    it("enqueues AI_VALIDATE with correct data", async () => {
        await enqueueAiValidate(BASE_PARAMS);

        expect(addJob).toHaveBeenCalledWith(
            "AI_PIPELINE",
            "AI_VALIDATE",
            expect.objectContaining({ type: "AI_VALIDATE", draftId: "draft_abc" }),
            expect.objectContaining({
                jobId: expect.stringContaining("ai_validate_email_123_"),
                attempts: 2,
            }),
        );
    });

    it("produces unique jobId on successive calls (regression: regeneration stuck at generating)", async () => {
        await enqueueAiValidate(BASE_PARAMS);
        vi.advanceTimersByTime(1);
        await enqueueAiValidate(BASE_PARAMS);

        const firstJobId = addJob.mock.calls[0][3].jobId;
        const secondJobId = addJob.mock.calls[1][3].jobId;
        expect(firstJobId).not.toBe(secondJobId);
    });
});

describe("enqueueAiSendReply", () => {
    it("enqueues AI_SEND_REPLY with correct data and uses draftId in jobId", async () => {
        await enqueueAiSendReply(BASE_PARAMS);

        expect(addJob).toHaveBeenCalledWith(
            "AI_PIPELINE",
            "AI_SEND_REPLY",
            expect.objectContaining({ type: "AI_SEND_REPLY", draftId: "draft_abc" }),
            expect.objectContaining({
                jobId: expect.stringContaining("ai_send_reply_draft_abc_"),
                attempts: 3,
            }),
        );
    });

    it("produces unique jobId on successive calls", async () => {
        await enqueueAiSendReply(BASE_PARAMS);
        vi.advanceTimersByTime(1);
        await enqueueAiSendReply(BASE_PARAMS);

        expect(addJob.mock.calls[0][3].jobId).not.toBe(addJob.mock.calls[1][3].jobId);
    });
});
