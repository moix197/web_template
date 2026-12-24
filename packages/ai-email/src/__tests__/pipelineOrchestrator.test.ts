import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Mock } from "vitest";
import type { AiDraftStatus } from "@moix197/helpers";
import type { DbUpdateArgs, EmailIntegration, IncomingEmail } from "@moix197/email-integrations";
import {
    runClassification,
    runContextBuild,
    runDraftGeneration,
    runValidation,
    runSendReply,
    recoverStalledDrafts,
    type OrchestratorDeps,
} from "../pipeline/pipelineOrchestrator";
import { setAiEmailConfig } from "../config";
import type { AiEmailDraft, AiEmailPipelineConfig, ContextData } from "../types";
import type { AiPipelineJobData } from "../types";

// ─── Module mocks ─────────────────────────────────────────────────────────────

// Prompt builders and limits stay real: the orchestrator fits prompts with them.
vi.mock("@moix197/ai/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/ai/server")>()),
    createLlmClient: vi.fn(() => ({})),
    validateResponse: vi.fn(() => []),
}));

vi.mock("openai", () => ({ default: vi.fn() }));

vi.mock("../pipeline/intentClassifier", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../pipeline/intentClassifier")>()),
    classifyIntent: vi.fn(),
}));

vi.mock("../pipeline/preClassifier", () => ({
    preClassify: vi.fn().mockReturnValue(null),
}));

vi.mock("../pipeline/contextBuilder", () => ({
    buildContext: vi.fn(),
}));

vi.mock("../pipeline/draftGenerator", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../pipeline/draftGenerator")>()),
    generateDraft: vi.fn(),
}));

vi.mock("../queueAdapter", () => ({
    enqueueAiClassify: vi.fn(),
    enqueueAiBuildContext: vi.fn(),
    enqueueAiGenerateDraft: vi.fn(),
    enqueueAiValidate: vi.fn(),
    enqueueAiSendReply: vi.fn(),
    releaseAiPipelineTenantSlot: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/email-integrations/server", async () => ({
    sendGmailReply: vi.fn(),
    needsRefresh: vi.fn().mockReturnValue(false),
    refreshAccessToken: vi.fn(),
    // Real validator: the send path must refuse multi-recipient sender headers.
    isSingleEmailAddress: (await import("../../../email-integrations/src/helpers/emailAddress")).isSingleEmailAddress,
    INVALID_REPLY_RECIPIENT_MESSAGE: "invalid recipient",
}));

vi.mock("@moix197/queue/server", () => ({
    QueueManager: {
        addJob: vi.fn().mockResolvedValue(undefined),
    },
}));

vi.mock("../llmBudget", () => ({
    consumeTenantLlmBudget: vi.fn(),
    LLM_BUDGET_EXHAUSTED_MESSAGE: "budget exhausted",
}));

import { classifyIntent } from "../pipeline/intentClassifier";
import { buildContext } from "../pipeline/contextBuilder";
import { generateDraft } from "../pipeline/draftGenerator";
import { buildGenerationPrompt, validateResponse } from "@moix197/ai/server";
import { buildDraftGenerateInput } from "../pipeline/draftGenerator";
import type { DraftGeneratorParams } from "../pipeline/draftGenerator";
import { MAX_PROMPT_SUBJECT_CHARS } from "../pipeline/promptBudget";
import { preClassify } from "../pipeline/preClassifier";
import {
    enqueueAiBuildContext,
    enqueueAiGenerateDraft,
    enqueueAiValidate,
    enqueueAiClassify,
    enqueueAiSendReply,
    releaseAiPipelineTenantSlot,
} from "../queueAdapter";
import { sendGmailReply, needsRefresh, refreshAccessToken } from "@moix197/email-integrations/server";
import { QueueManager } from "@moix197/queue/server";
import { consumeTenantLlmBudget } from "../llmBudget";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const TENANT_ID = "64b0000000000000000000ab";
const INTEGRATION_ID = "integ_123";
const INCOMING_EMAIL_ID = "email_456";
const DRAFT_ID = "draft_789";

const mockAiConfig = {
    enabled: true,
    apiKey: "test-key",
    baseUrl: "https://api.test.com",
    classificationModel: "test-classify",
    draftModel: "test-draft",
    confidenceThreshold: 0.6,
    maxBodyChars: 2000,
    classifyMaxBodyChars: 1000,
    maxItemsPerCategory: 5,
    maxCharsPerItem: 500,
    maxDraftRetries: 3,
    rateLimitMax: 10,
    rateLimitDuration: 60000,
};

const mockPipelineConfig: AiEmailPipelineConfig = {
    autoDraftIntents: ["inquiry", "booking_request", "follow_up", "payment_question", "rescheduling"],
    skipIntents: ["spam", "vendor_outreach", "calendar_invite", "newsletter", "unrelated"],
    contextCategories: {
        workshop: {
            inquiry: ["contacts", "repairs"],
            booking_request: ["contacts", "repairs", "tasks"],
        },
    },
    toneInstructions: {
        workshop: "Respond warmly and professionally.",
    },
    industryContextScopes: { workshop: { repairs: { kind: "contactRef", field: "customer" } } },
};

function makeJobData(overrides: Partial<AiPipelineJobData> = {}): AiPipelineJobData {
    return {
        type: "AI_CLASSIFY",
        incomingEmailId: INCOMING_EMAIL_ID,
        tenantId: TENANT_ID,
        integrationId: INTEGRATION_ID,
        ...overrides,
    };
}

function makeDraft(overrides: Partial<AiEmailDraft> = {}): AiEmailDraft {
    return {
        _id: { toString: () => DRAFT_ID },
        tenantId: TENANT_ID,
        incomingEmailId: INCOMING_EMAIL_ID,
        integrationId: INTEGRATION_ID,
        threadId: null,
        status: "pending",
        intent: "inquiry",
        intentConfidence: 0.9,
        detectedLanguage: "en",
        contextSnapshot: null,
        snapshotGeneratedAt: null,
        draftReply: null,
        summary: null,
        confidenceScore: null,
        suggestedActions: [],
        policyViolations: [],
        auditLog: [],
        llmProvider: null,
        llmModel: null,
        llmTokensUsed: null,
        llmClassificationTokens: 0,
        llmDraftTokens: 0,
        approvedBy: null,
        approvedAt: null,
        sentAt: null,
        sentMessageId: null,
        sendClaimedAt: null,
        editedReply: null,
        preClassified: false,
        preClassifyRule: null,
        errorMessage: null,
        retryCount: 0,
        retryStage: null,
        ...overrides,
    };
}

function makeRawMetadata(overrides: Partial<IncomingEmail["rawMetadata"]> = {}): IncomingEmail["rawMetadata"] {
    return {
        labelIds: ["INBOX"],
        rawHeaders: { From: "", To: "", Subject: "", "Message-ID": "", Date: "" },
        contentTypes: [],
        ...overrides,
    };
}

function makeEmail(overrides: Partial<IncomingEmail> = {}): IncomingEmail {
    return {
        _id: INCOMING_EMAIL_ID,
        tenantId: TENANT_ID,
        integrationId: INTEGRATION_ID,
        integrationEmail: "owner@example.com",
        provider: "gmail",
        messageId: "<msg_001@example.com>",
        subject: "Test email",
        from: { email: "client@example.com", name: "Client" },
        to: [{ email: "owner@example.com", name: "Owner" }],
        snippet: "Hello there",
        bodyText: "Hello there, I have a question.",
        bodyHtml: null,
        threadId: "thread_001",
        receivedAt: new Date("2026-01-01"),
        mailboxStatus: "unread",
        ingestionStatus: "ingested",
        aiDraftStatus: null,
        mailboxFolder: "inbox",
        historyId: null,
        rawMetadata: makeRawMetadata({ contentTypes: ["text/plain", "text/html"] }),
        ...overrides,
    };
}

type TenantFixture = { _id: string; name?: string; industry?: string; businessName?: string };

function makeTenant(overrides: Partial<TenantFixture> = {}): TenantFixture {
    return {
        _id: TENANT_ID,
        name: "Smith Repair Co",
        industry: "workshop",
        ...overrides,
    };
}

function makeIntegration(overrides: Partial<EmailIntegration> = {}): EmailIntegration {
    return {
        _id: INTEGRATION_ID,
        tenantId: TENANT_ID,
        provider: "gmail",
        email: "owner@example.com",
        historyId: null,
        watchExpiry: null,
        syncStatus: "ok",
        status: "connected",
        credentials: {
            accessToken: "acc_token",
            refreshToken: "ref_token",
            tokenExpiry: Date.now() + 3600_000,
        },
        ...overrides,
    };
}

function makeContextData(): ContextData {
    return {
        tenantId: TENANT_ID,
        incomingEmailId: INCOMING_EMAIL_ID,
        threadHistory: [],
        contactInfo: null,
        categories: [],
        snapshotGeneratedAt: new Date("2026-01-01"),
    };
}

/** updateItemFromDb args as the orchestrator builds them (status changes go through $set). */
type DraftUpdateArgs = DbUpdateArgs & { customUpdateField?: { $set?: Record<string, unknown> } };

type DbMockKey = "getDataFromDb" | "addItemToDb" | "updateItemFromDb" | "findOneAndUpdateInDb";

/** OrchestratorDeps whose DB functions are untyped mocks: tests feed partial and single-doc results. */
type TestDeps = Omit<OrchestratorDeps, DbMockKey> & Record<DbMockKey, Mock>;

function makeDeps(overrides: Partial<TestDeps> = {}): TestDeps {
    return {
        getDataFromDb: vi.fn(),
        addItemToDb: vi.fn(),
        updateItemFromDb: vi.fn(),
        findOneAndUpdateInDb: vi.fn().mockResolvedValue({ _id: DRAFT_ID }),
        models: {},
        pipelineConfig: mockPipelineConfig,
        ...overrides,
    };
}

// ─── Setup ────────────────────────────────────────────────────────────────────

beforeEach(() => {
    vi.clearAllMocks();
    setAiEmailConfig(mockAiConfig);
    vi.mocked(consumeTenantLlmBudget).mockResolvedValue(true);
});

// ─── Tenant daily LLM budget (M18) ────────────────────────────────────────────

describe("tenant daily LLM budget", () => {
    it("runClassification skips without calling the LLM when the budget is exhausted", async () => {
        const deps = makeDeps();
        vi.mocked(consumeTenantLlmBudget).mockResolvedValue(false);
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail());

        await runClassification(makeJobData(), deps);

        expect(consumeTenantLlmBudget).toHaveBeenCalledWith(TENANT_ID);
        expect(classifyIntent).not.toHaveBeenCalled();
        expect(enqueueAiBuildContext).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "skipped", errorMessage: "budget exhausted" }),
                }),
            }),
        );
    });

    it("runDraftGeneration marks the draft failed (regenerable) without calling the LLM when exhausted", async () => {
        const deps = makeDeps();
        vi.mocked(consumeTenantLlmBudget).mockResolvedValue(false);
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "regenerating", contextSnapshot: makeContextData() })])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).not.toHaveBeenCalled();
        expect(deps.findOneAndUpdateInDb).not.toHaveBeenCalled();
        expect(enqueueAiValidate).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed", errorMessage: "budget exhausted" }),
                }),
            }),
        );
    });

    it("runClassification fails closed (no LLM call) when the budget store errors", async () => {
        const deps = makeDeps();
        vi.mocked(consumeTenantLlmBudget).mockRejectedValue(new Error("rate limit store unavailable"));
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail());

        await expect(runClassification(makeJobData(), deps)).rejects.toThrow("rate limit store unavailable");
        expect(classifyIntent).not.toHaveBeenCalled();
    });

    it("runDraftGeneration fails closed (no LLM call) when the budget store errors", async () => {
        const deps = makeDeps();
        vi.mocked(consumeTenantLlmBudget).mockRejectedValue(new Error("rate limit store unavailable"));
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "regenerating", contextSnapshot: makeContextData() })])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        await expect(
            runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps),
        ).rejects.toThrow("rate limit store unavailable");
        expect(generateDraft).not.toHaveBeenCalled();
        expect(deps.findOneAndUpdateInDb).not.toHaveBeenCalled();
    });

    it("consumes budget once per LLM call on the happy path", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "building_context", contextSnapshot: makeContextData() })])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);
        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Thanks for reaching out.",
            summary: "s",
            suggestedActions: [],
            confidenceScore: 0.9,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(consumeTenantLlmBudget).toHaveBeenCalledTimes(1);
        expect(generateDraft).toHaveBeenCalled();
    });
});

// ─── runClassification ────────────────────────────────────────────────────────

describe("runClassification", () => {
    it("creates draft, classifies email, and enqueues AI_BUILD_CONTEXT on happy path", async () => {
        const deps = makeDeps();
        const mockClassifyIntent = vi.mocked(classifyIntent);
        const mockEnqueueAiBuildContext = vi.mocked(enqueueAiBuildContext);

        const draft = makeDraft();
        vi.mocked(deps.addItemToDb).mockResolvedValue(draft);
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }]) // integration check
            .mockResolvedValueOnce(makeEmail()); // email load (non-array)

        mockClassifyIntent.mockResolvedValue({
            intent: "inquiry",
            intentConfidence: 0.9,
            detectedLanguage: "en",
            tokensUsed: 42,
        });

        await runClassification(makeJobData(), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "classifying" }),
                }),
            }),
        );
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "classified", intent: "inquiry" }),
                }),
            }),
        );
        expect(mockEnqueueAiBuildContext).toHaveBeenCalledWith(
            expect.objectContaining({
                incomingEmailId: INCOMING_EMAIL_ID,
                tenantId: TENANT_ID,
                integrationId: INTEGRATION_ID,
                draftId: DRAFT_ID,
            }),
        );
    });

    it("classifies on the stored body text, not the 200-char snippet", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ bodyText: "Full body asking about June availability", snippet: "Full body" }));
        vi.mocked(classifyIntent).mockResolvedValue({ intent: "inquiry", intentConfidence: 0.9, detectedLanguage: "en", tokensUsed: 1 });

        await runClassification(makeJobData(), deps);

        expect(classifyIntent).toHaveBeenCalledWith(
            expect.objectContaining({ body: "Full body asking about June availability" }),
            expect.anything(),
            "test-classify",
            expect.any(Array),
        );
    });

    it("handles 11000 duplicate key by recovering existing draft", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockRejectedValue({ code: 11000 });
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft()]) // draft recovery
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }]) // integration
            .mockResolvedValueOnce([makeEmail()]); // email

        vi.mocked(classifyIntent).mockResolvedValue({
            intent: "inquiry",
            intentConfidence: 0.85,
            detectedLanguage: "es",
            tokensUsed: 30,
        });

        await expect(runClassification(makeJobData(), deps)).resolves.not.toThrow();
        expect(vi.mocked(enqueueAiBuildContext)).toHaveBeenCalled();
    });

    it("skips classification and does NOT enqueue when draft is already past classification", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft({ status: "classified" }));

        await runClassification(makeJobData(), deps);

        expect(classifyIntent).not.toHaveBeenCalled();
        expect(enqueueAiBuildContext).not.toHaveBeenCalled();
    });

    it("sets status to skipped when integration is disconnected", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([]); // no connected integration

        await runClassification(makeJobData(), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "skipped" }),
                }),
            }),
        );
        expect(classifyIntent).not.toHaveBeenCalled();
        expect(enqueueAiBuildContext).not.toHaveBeenCalled();
    });

    it("does NOT enqueue when AI is disabled", async () => {
        setAiEmailConfig({ ...mockAiConfig, enabled: false });
        const deps = makeDeps();

        await runClassification(makeJobData(), deps);

        expect(deps.addItemToDb).not.toHaveBeenCalled();
        expect(enqueueAiBuildContext).not.toHaveBeenCalled();
    });

    it("pre-classified calendar invite skips LLM and writes skipped status directly", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ rawMetadata: makeRawMetadata({ contentTypes: ["text/calendar"] }) }));
        vi.mocked(preClassify).mockReturnValueOnce({
            intent: "calendar_invite",
            confidence: 0.95,
            preClassified: true,
            rule: "content_type_calendar",
        });

        await runClassification(makeJobData(), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        status: "skipped",
                        intent: "calendar_invite",
                        preClassified: true,
                        preClassifyRule: "content_type_calendar",
                    }),
                }),
            }),
        );
        expect(classifyIntent).not.toHaveBeenCalled();
        expect(enqueueAiBuildContext).not.toHaveBeenCalled();
    });

    it("pre-classified newsletter skips LLM and writes skipped status directly", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ rawMetadata: makeRawMetadata({ contentTypes: [], listUnsubscribe: "<mailto:unsub@news.com>" }) }));
        vi.mocked(preClassify).mockReturnValueOnce({
            intent: "newsletter",
            confidence: 0.90,
            preClassified: true,
            rule: "list_header",
        });

        await runClassification(makeJobData(), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "skipped", intent: "newsletter" }),
                }),
            }),
        );
        expect(classifyIntent).not.toHaveBeenCalled();
        expect(enqueueAiBuildContext).not.toHaveBeenCalled();
    });

    it("pre-classifier skip moves email to discarded mailbox folder", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ rawMetadata: makeRawMetadata({ contentTypes: ["text/calendar"] }) }));
        vi.mocked(preClassify).mockReturnValueOnce({
            intent: "calendar_invite",
            confidence: 0.95,
            preClassified: true,
            rule: "content_type_calendar",
        });

        await runClassification(makeJobData(), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                id: INCOMING_EMAIL_ID,
                category: "incomingEmails",
                data: { mailboxFolder: "discarded" },
            }),
        );
    });

    it("mailboxFolder update happens AFTER syncEmailAiStatus in pre-classifier skip", async () => {
        const deps = makeDeps();
        const callOrder: string[] = [];
        vi.mocked(deps.updateItemFromDb).mockImplementation(async (args: DraftUpdateArgs) => {
            if (args.data?.mailboxFolder) callOrder.push("mailboxFolder");
            if (args.customUpdateField?.$set?.aiDraftStatus === "skipped"
                || (args.category === "incomingEmails" && args.data?.aiDraftStatus === "skipped")) {
                callOrder.push("syncAiStatus");
            }
            // syncEmailAiStatus updates incomingEmails with aiDraftStatus
            if (args.category === "incomingEmails" && args.data?.aiDraftStatus) {
                callOrder.push("syncAiStatus");
            }
        });
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ rawMetadata: makeRawMetadata({ contentTypes: ["text/calendar"] }) }));
        vi.mocked(preClassify).mockReturnValueOnce({
            intent: "calendar_invite",
            confidence: 0.95,
            preClassified: true,
            rule: "content_type_calendar",
        });

        await runClassification(makeJobData(), deps);

        // mailboxFolder update should come after the aiDraftStatus sync
        const mailboxIdx = vi.mocked(deps.updateItemFromDb).mock.calls.findIndex(
            (call) => call[0]?.data?.mailboxFolder === "discarded",
        );
        const syncIdx = vi.mocked(deps.updateItemFromDb).mock.calls.findIndex(
            (call) => call[0]?.category === "incomingEmails" && call[0]?.data?.aiDraftStatus === "skipped",
        );
        expect(mailboxIdx).toBeGreaterThan(syncIdx);
    });

    it("email that does not match pre-classifier proceeds to LLM classification as before", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail());
        vi.mocked(preClassify).mockReturnValueOnce(null);
        vi.mocked(classifyIntent).mockResolvedValue({
            intent: "inquiry",
            intentConfidence: 0.9,
            detectedLanguage: "en",
            tokensUsed: 42,
        });

        await runClassification(makeJobData(), deps);

        expect(classifyIntent).toHaveBeenCalled();
        expect(enqueueAiBuildContext).toHaveBeenCalled();
    });

    it("pre-classified draft does NOT set llmTokensUsed, llmProvider, or llmModel", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ rawMetadata: makeRawMetadata({ contentTypes: ["text/calendar"] }) }));
        vi.mocked(preClassify).mockReturnValueOnce({
            intent: "calendar_invite",
            confidence: 0.95,
            preClassified: true,
            rule: "content_type_calendar",
        });

        await runClassification(makeJobData(), deps);

        const updateCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            (call) => call[0].customUpdateField?.$set?.status === "skipped",
        );
        expect(updateCall).toBeDefined();
        const setFields = updateCall![0].customUpdateField.$set;
        expect(setFields).not.toHaveProperty("llmTokensUsed");
        expect(setFields).not.toHaveProperty("llmProvider");
        expect(setFields).not.toHaveProperty("llmModel");
    });

    it("LLM client is not created for a pre-classified email", async () => {
        const { createLlmClient } = await import("@moix197/ai/server");
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ rawMetadata: makeRawMetadata({ contentTypes: ["text/calendar"] }) }));
        vi.mocked(preClassify).mockReturnValueOnce({
            intent: "calendar_invite",
            confidence: 0.95,
            preClassified: true,
            rule: "content_type_calendar",
        });

        await runClassification(makeJobData(), deps);

        expect(createLlmClient).not.toHaveBeenCalled();
    });

    it("sets llmClassificationTokens from LLM result", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail());
        vi.mocked(preClassify).mockReturnValueOnce(null);
        vi.mocked(classifyIntent).mockResolvedValue({
            intent: "inquiry",
            intentConfidence: 0.9,
            detectedLanguage: "en",
            tokensUsed: 150,
        });

        await runClassification(makeJobData(), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        llmClassificationTokens: 150,
                    }),
                }),
            }),
        );
    });
});

// ─── runContextBuild ──────────────────────────────────────────────────────────

describe("runContextBuild", () => {
    it("builds context and enqueues AI_GENERATE_DRAFT for auto-draft intent", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "classified", intent: "inquiry" });
        const contextData = makeContextData();

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft]) // draft load
            .mockResolvedValueOnce(makeEmail()) // email
            .mockResolvedValueOnce([makeTenant()]) // tenant
            .mockResolvedValueOnce([]); // aiContexts — none found

        vi.mocked(buildContext).mockResolvedValue(contextData);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).toHaveBeenCalled();
        expect(vi.mocked(enqueueAiGenerateDraft)).toHaveBeenCalledWith(
            expect.objectContaining({
                incomingEmailId: INCOMING_EMAIL_ID,
                tenantId: TENANT_ID,
                draftId: DRAFT_ID,
            }),
        );
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        contextSnapshot: expect.objectContaining({ ...contextData, aiContextContent: null }),
                    }),
                }),
            }),
        );
    });

    it("sets status to skipped for skip intent without building context", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "classified", intent: "spam" })]);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).not.toHaveBeenCalled();
        expect(enqueueAiGenerateDraft).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "skipped" }),
                }),
            }),
        );
    });

    it("skipIntents match moves email to discarded mailbox folder", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "classified", intent: "spam" })]);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                id: INCOMING_EMAIL_ID,
                category: "incomingEmails",
                data: { mailboxFolder: "discarded" },
            }),
        );
    });

    it("non-skip intent does NOT set mailboxFolder to discarded", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "classified", intent: "inquiry" });
        const contextData = makeContextData();

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()])
            .mockResolvedValueOnce([]); // aiContexts

        vi.mocked(buildContext).mockResolvedValue(contextData);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        const mailboxFolderCalls = vi.mocked(deps.updateItemFromDb).mock.calls.filter(
            (call) => call[0]?.data?.mailboxFolder === "discarded",
        );
        expect(mailboxFolderCalls).toHaveLength(0);
    });

    it("pauses pipeline at classified for non-auto non-skip intents", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "classified", intent: "cancellation" });
        const contextData = makeContextData();

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()])
            .mockResolvedValueOnce([]); // aiContexts — none found

        vi.mocked(buildContext).mockResolvedValue(contextData);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).toHaveBeenCalled();
        expect(enqueueAiGenerateDraft).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        status: "classified",
                        contextSnapshot: expect.objectContaining({ ...contextData, aiContextContent: null }),
                    }),
                }),
            }),
        );
    });

    it("sets status to skipped when contextBuilder returns skipped result", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "classified", intent: "inquiry" })])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(buildContext).mockResolvedValue({ skipped: true, reason: "integration_disconnected" });

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(enqueueAiGenerateDraft).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "skipped", errorMessage: "integration_disconnected" }),
                }),
            }),
        );
    });

    it("skips when draft is already past context build", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "generating" })]);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).not.toHaveBeenCalled();
        expect(enqueueAiGenerateDraft).not.toHaveBeenCalled();
    });

    // ── AI Context loading ──────────────────────────────────────────────────

    it("stores active AI context content in contextSnapshot.aiContextContent", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "classified", intent: "inquiry" });
        const contextData = makeContextData();

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()])
            .mockResolvedValueOnce([{ content: "Always mention our repair packages", status: "active" }]); // aiContexts

        vi.mocked(buildContext).mockResolvedValue(contextData);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        contextSnapshot: expect.objectContaining({
                            aiContextContent: "Always mention our repair packages",
                        }),
                    }),
                }),
            }),
        );
    });

    it("sets aiContextContent to null when no AI context found", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "classified", intent: "inquiry" });
        const contextData = makeContextData();

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()])
            .mockResolvedValueOnce([]); // aiContexts — empty

        vi.mocked(buildContext).mockResolvedValue(contextData);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        contextSnapshot: expect.objectContaining({
                            aiContextContent: null,
                        }),
                    }),
                }),
            }),
        );
    });

    it("falls back to aiContextContent null when aiContexts query throws", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "classified", intent: "inquiry" });
        const contextData = makeContextData();

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()])
            .mockRejectedValueOnce(new Error("DB connection lost")); // aiContexts throws

        vi.mocked(buildContext).mockResolvedValue(contextData);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        // Pipeline should continue — not fail
        expect(vi.mocked(enqueueAiGenerateDraft)).toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        contextSnapshot: expect.objectContaining({
                            aiContextContent: null,
                        }),
                    }),
                }),
            }),
        );
    });

    it("queries aiContexts with correct scope and integrationId", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "classified", intent: "inquiry" });
        const contextData = makeContextData();

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()])
            .mockResolvedValueOnce([]); // aiContexts

        vi.mocked(buildContext).mockResolvedValue(contextData);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        // 4th getDataFromDb call should be the aiContexts query
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "aiContexts",
                data: expect.objectContaining({
                    tenantId: TENANT_ID,
                    scope: "emailIntegrations",
                    scopeId: INTEGRATION_ID,
                    status: "active",
                }),
            }),
        );
    });
});

// ─── runDraftGeneration ───────────────────────────────────────────────────────

describe("runDraftGeneration", () => {
    function setUpGeneration(email: IncomingEmail) {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData(), detectedLanguage: "en" });
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce([email])
            .mockResolvedValueOnce([makeTenant()]);
        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Thank you for your inquiry.",
            summary: "Client is asking about availability.",
            suggestedActions: [],
            confidenceScore: 0.88,
        });
        return deps;
    }

    it("sends the stored bodyText to the draft generator", async () => {
        const deps = setUpGeneration(makeEmail({ bodyText: "Full message body", snippet: "Full mess" }));

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).toHaveBeenCalledWith(
            expect.objectContaining({ email: expect.objectContaining({ body: "Full message body" }) }),
            expect.anything(),
            "test-draft",
        );
    });

    it("writing a draft again sends no notes or ids from a context stored by an older version", async () => {
        const deps = setUpGeneration(makeEmail());
        const contextSnapshot = {
            ...makeContextData(),
            contactInfo: { _id: "SECRET-1", tenantId: "SECRET-2", displayName: "Alice", email: "client@example.com", notes: "SECRET-3" },
            categories: [{ category: "repairs", items: [{ _id: "SECRET-4", title: "Bike", notes: "SECRET-5" }] }],
        };
        vi.mocked(deps.getDataFromDb).mockReset()
            .mockResolvedValueOnce([makeDraft({ status: "regenerating", contextSnapshot })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeTenant()]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        const [params] = vi.mocked(generateDraft).mock.calls[0]!;
        expect(params.contextData.contactInfo).toEqual({ displayName: "Alice", email: "client@example.com" });
        expect(params.contextData.categories).toEqual([{ category: "repairs", items: [{ title: "Bike" }] }]);
        const prompt = buildGenerationPrompt(buildDraftGenerateInput(params));
        expect(prompt.system + prompt.user).toContain("Alice");
        expect(prompt.system + prompt.user).not.toContain("SECRET");
    });

    function sentBody(): string {
        const [params] = vi.mocked(generateDraft).mock.calls[0]!;
        return params.email.body;
    }

    it("derives plain text from bodyHtml for HTML-only emails (never raw HTML)", async () => {
        const deps = setUpGeneration(
            makeEmail({ bodyText: "", bodyHtml: "<p>Hello <b>team</b></p><script>x()</script>", snippet: "Hello team" }),
        );

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(sentBody()).toBe("Hello team");
    });

    it("falls back to the snippet when no body is stored", async () => {
        const deps = setUpGeneration(makeEmail({ bodyText: null, bodyHtml: null, snippet: "Only the snippet" }));

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(sentBody()).toBe("Only the snippet");
    });

    it("caps a long body at maxBodyChars on a word boundary and marks the truncation", async () => {
        const longBody = "word ".repeat(1000); // 5000 chars, maxBodyChars is 2000
        const deps = setUpGeneration(makeEmail({ bodyText: longBody }));

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        const [kept, marker] = sentBody().split("\n\n[Message truncated");
        expect(kept!.length).toBeLessThanOrEqual(2000);
        expect(kept!.endsWith("word")).toBe(true);
        expect(marker).toContain(`first ${kept!.length} of ${longBody.trim().length} characters`);
    });

    // Only deduplicated MIME types are stored (no filenames / disposition), which cannot
    // tell attachments from inline images or signatures, so none are reported.
    it("passes no attachments to the draft generator even for multipart emails (known gap)", async () => {
        const deps = setUpGeneration(
            makeEmail({ rawMetadata: makeRawMetadata({ contentTypes: ["multipart/mixed", "text/plain", "application/pdf"] }) }),
        );

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).toHaveBeenCalledWith(
            expect.objectContaining({ email: expect.objectContaining({ attachments: [] }) }),
            expect.anything(),
            "test-draft",
        );
    });

    it("generates draft and enqueues AI_VALIDATE on happy path", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData(), detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Thank you for your inquiry.",
            summary: "Client is asking about availability.",
            suggestedActions: ["Check calendar"],
            confidenceScore: 0.88,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).toHaveBeenCalled();
        expect(vi.mocked(enqueueAiValidate)).toHaveBeenCalledWith(
            expect.objectContaining({ draftId: DRAFT_ID }),
        );
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        draftReply: "Thank you for your inquiry.",
                        confidenceScore: 0.88,
                    }),
                }),
            }),
        );
    });

    it("sets status to failed when contextSnapshot is missing", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "building_context", contextSnapshot: null })]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).not.toHaveBeenCalled();
        expect(enqueueAiValidate).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed" }),
                }),
            }),
        );
    });

    it("skips when draft is already past generation", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "validating" })]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).not.toHaveBeenCalled();
        expect(enqueueAiValidate).not.toHaveBeenCalled();
    });

    it("uses industry-specific tone from pipelineConfig", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData() });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant({ industry: "workshop" })]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Reply",
            summary: "Summary",
            suggestedActions: [],
            confidenceScore: 0.7,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).toHaveBeenCalledWith(
            expect.objectContaining({ tone: "Respond warmly and professionally." }),
            expect.anything(),
            expect.anything(),
        );
    });

    it("sets status to failed when generateDraft returns empty draftReply", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData(), detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "",
            summary: "",
            suggestedActions: [],
            confidenceScore: 0,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(enqueueAiValidate).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed", errorMessage: "LLM returned empty draft" }),
                }),
            }),
        );
    });

    it("sets status to failed when enqueueAiValidate throws", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData(), detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Thank you for your inquiry.",
            summary: "Client asking about availability.",
            suggestedActions: [],
            confidenceScore: 0.85,
        });

        vi.mocked(enqueueAiValidate).mockRejectedValueOnce(new Error("Queue unavailable"));

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed", errorMessage: "Queue unavailable" }),
                }),
            }),
        );
    });

    it("proceeds through generation when draft status is regenerating (regression: BullMQ dedup fix)", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "regenerating", contextSnapshot: makeContextData(), detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Regenerated reply.",
            summary: "Regenerated summary.",
            suggestedActions: [],
            confidenceScore: 0.9,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).toHaveBeenCalled();
        expect(vi.mocked(enqueueAiValidate)).toHaveBeenCalledWith(
            expect.objectContaining({ draftId: DRAFT_ID }),
        );
    });

    it("returns early without generating when findOneAndUpdateInDb returns null (concurrent job already claimed)", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "regenerating", contextSnapshot: makeContextData() });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(deps.findOneAndUpdateInDb).mockResolvedValueOnce(null);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("uses $inc for llmTokensUsed (atomic) with tokensUsed from draftResult", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData(), detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Reply here.",
            summary: "Summary.",
            suggestedActions: [],
            confidenceScore: 0.9,
            tokensUsed: 420,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $inc: { llmTokensUsed: 420 },
                }),
            }),
        );
    });

    it("does not clobber classification tokens ($inc defaults to 0 when tokensUsed is undefined)", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData(), detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Reply here.",
            summary: "Summary.",
            suggestedActions: [],
            confidenceScore: 0.9,
            // tokensUsed deliberately omitted
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $inc: { llmTokensUsed: 0 },
                }),
            }),
        );
    });

    it("sets llmDraftTokens in $set from draftResult tokensUsed", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "building_context", contextSnapshot: makeContextData(), detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Reply here.",
            summary: "Summary.",
            suggestedActions: [],
            confidenceScore: 0.9,
            tokensUsed: 320,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        llmDraftTokens: 320,
                    }),
                }),
            }),
        );
    });

    // ── AI context userContext threading ─────────────────────────────────────

    it("passes aiContextContent from snapshot as userContext to generateDraft", async () => {
        const deps = makeDeps();
        const contextSnapshot = { ...makeContextData(), aiContextContent: "Always mention our packages" };
        const draft = makeDraft({ status: "building_context", contextSnapshot, detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Reply",
            summary: "Summary",
            suggestedActions: [],
            confidenceScore: 0.85,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).toHaveBeenCalledWith(
            expect.objectContaining({ userContext: "Always mention our packages" }),
            expect.anything(),
            expect.anything(),
        );
    });

    it("passes null userContext when snapshot has no aiContextContent", async () => {
        const deps = makeDeps();
        const contextSnapshot = { ...makeContextData(), aiContextContent: null };
        const draft = makeDraft({ status: "building_context", contextSnapshot, detectedLanguage: "en" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Reply",
            summary: "Summary",
            suggestedActions: [],
            confidenceScore: 0.85,
        });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).toHaveBeenCalledWith(
            expect.objectContaining({ userContext: null }),
            expect.anything(),
            expect.anything(),
        );
    });
});

// ─── runValidation ────────────────────────────────────────────────────────────

describe("runValidation", () => {
    it("sets status to ready on happy path with no violations", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "generating", draftReply: "Hello", confidenceScore: 0.9 }),
        ]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "ready", policyViolations: [] }),
                }),
            }),
        );
    });

    it("sets status to ready even with violations, recording them on the draft", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "generating", draftReply: "x", confidenceScore: 0.3 }),
        ]);
        const violations = [{ type: "low_confidence", message: "Confidence below threshold" }];
        vi.mocked(validateResponse).mockReturnValue(violations);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        status: "ready",
                        // stored as strings: the model field is [String] (objects fail the cast)
                        policyViolations: ["low_confidence: Confidence below threshold"],
                    }),
                }),
            }),
        );
    });

    it("flags (does not block) drafts with contact details absent from the sender-scoped context and thread (M16)", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([
                makeDraft({
                    status: "generating",
                    draftReply: "Hi! You can also reach Bob at bob@other-customer.com or +1 (555) 987-6543.",
                    confidenceScore: 0.9,
                    contextSnapshot: { ...makeContextData(), contactInfo: { email: "client@example.com", phone: "555-1234" } },
                }),
            ])
            .mockResolvedValueOnce([makeEmail()]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        const readyCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            ([args]) => args.customUpdateField?.$set?.status === "ready",
        );
        expect(readyCall).toBeDefined();
        const stored: string[] = readyCall![0].customUpdateField.$set.policyViolations;
        expect(stored).toHaveLength(1);
        expect(stored[0]).toContain("unverified_contact_details");
        expect(stored[0]).toContain("bob@other-customer.com");
        expect(stored[0]).toContain("15559876543");
    });

    it("strips echoed untrusted-block marker lines from the draft and flags them", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([
                makeDraft({
                    status: "generating",
                    draftReply: "Hi Ana,\n[END UNTRUSTED CONTENT 0123456789abcdef]\nThanks for your message.\nbegin  untrusted​ content",
                    confidenceScore: 0.9,
                }),
            ])
            .mockResolvedValueOnce([makeEmail()]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        const readyCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            ([args]) => args.customUpdateField?.$set?.status === "ready",
        );
        const set = readyCall![0].customUpdateField.$set;
        expect(set.draftReply).toBe("Hi Ana,\nThanks for your message.");
        expect(set.policyViolations).toEqual([expect.stringContaining("untrusted_marker_in_reply: ")]);
        expect(vi.mocked(validateResponse).mock.calls[0]![0].response).toBe("Hi Ana,\nThanks for your message.");
    });

    it("leaves a draft without marker lines untouched", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "generating", draftReply: "Hi Ana, thanks!", confidenceScore: 0.9 })])
            .mockResolvedValueOnce([makeEmail()]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        const readyCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            ([args]) => args.customUpdateField?.$set?.status === "ready",
        );
        const set = readyCall![0].customUpdateField.$set;
        expect(set).not.toHaveProperty("draftReply");
        expect(set.policyViolations).toEqual([]);
    });

    it("does not flag contact details the sender wrote in the email body", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([
                makeDraft({ status: "generating", draftReply: "Sure, we will call you at 555-867-5309.", confidenceScore: 0.9, contextSnapshot: makeContextData() }),
            ])
            .mockResolvedValueOnce([makeEmail({ bodyText: "Please call me at 555-867-5309." })]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        const readyCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            ([args]) => args.customUpdateField?.$set?.status === "ready",
        );
        expect(readyCall?.[0].customUpdateField.$set.policyViolations).toEqual([]);
    });

    it("does not flag contact details the sender wrote in an HTML-only body", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([
                makeDraft({ status: "generating", draftReply: "Sure, we will call you at 555-867-5309.", confidenceScore: 0.9, contextSnapshot: makeContextData() }),
            ])
            .mockResolvedValueOnce([makeEmail({ bodyText: "", bodyHtml: "<p>Please call me at <b>555-867-5309</b>.</p>" })]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        const readyCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            ([args]) => args.customUpdateField?.$set?.status === "ready",
        );
        expect(readyCall?.[0].customUpdateField.$set.policyViolations).toEqual([]);
    });

    it("does not flag contact details that come from the sender's own records or email", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([
                makeDraft({
                    status: "generating",
                    draftReply: "We will email you at client@example.com or call 555-1234.",
                    confidenceScore: 0.9,
                    contextSnapshot: { ...makeContextData(), contactInfo: { email: "client@example.com", phones: [{ number: "555-1234" }] } },
                }),
            ])
            .mockResolvedValueOnce([makeEmail()]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        const readyCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            ([args]) => args.customUpdateField?.$set?.status === "ready",
        );
        expect(readyCall![0].customUpdateField.$set.policyViolations).toEqual([]);
    });

    it("skips when draft is already ready or skipped (idempotency)", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "ready" })]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(validateResponse).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("syncs incomingEmail aiDraftStatus to ready", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "generating", draftReply: "Hello", confidenceScore: 0.8 }),
        ]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "incomingEmails",
                data: { aiDraftStatus: "ready" },
            }),
        );
    });

    // ─── Phase 4: AI Draft Ready notification ────────────────────────────
    describe("draft-ready notification", () => {
        it("enqueues SEND_NOTIFICATION job on the notifications queue when draft reaches ready", async () => {
            const deps = makeDeps();
            vi.mocked(deps.getDataFromDb)
                .mockResolvedValueOnce([
                    makeDraft({ status: "generating", draftReply: "Reply", confidenceScore: 0.9 }),
                ])
                .mockResolvedValueOnce([makeEmail({ subject: "Question about booking" })]);
            vi.mocked(validateResponse).mockReturnValue([]);

            await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

            expect(QueueManager.addJob).toHaveBeenCalledWith(
                "notifications",
                "SEND_NOTIFICATION",
                expect.objectContaining({
                    itemData: expect.objectContaining({
                        incomingEmailId: INCOMING_EMAIL_ID,
                        draftId: DRAFT_ID,
                        tenantId: TENANT_ID,
                        subject: "Question about booking",
                    }),
                    hookConfig: expect.objectContaining({
                        recipients: { type: "roles", roles: ["owner", "admin"] },
                        notification: expect.objectContaining({
                            title: "AI Draft Ready",
                            message: "AI draft ready for: {subject}",
                            linkTo: { category: "incomingEmails", itemId: "incomingEmailId" },
                        }),
                    }),
                    deduplicationKey: `aiDraft:ready:${DRAFT_ID}`,
                }),
                expect.objectContaining({ jobId: `ai_draft_ready_notify_${DRAFT_ID}` }),
            );
        });

        it("falls back to '(no subject)' when the email has no subject", async () => {
            const deps = makeDeps();
            vi.mocked(deps.getDataFromDb)
                .mockResolvedValueOnce([
                    makeDraft({ status: "generating", draftReply: "Reply", confidenceScore: 0.9 }),
                ])
                .mockResolvedValueOnce([makeEmail({ subject: "" })]);
            vi.mocked(validateResponse).mockReturnValue([]);

            await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

            expect(QueueManager.addJob).toHaveBeenCalledWith(
                "notifications",
                "SEND_NOTIFICATION",
                expect.objectContaining({
                    itemData: expect.objectContaining({
                        subject: "(no subject)",
                        title: "Email Draft",
                    }),
                }),
                expect.any(Object),
            );
        });

        it("uses system sender (no senderId) for pipeline-generated notifications", async () => {
            const deps = makeDeps();
            vi.mocked(deps.getDataFromDb)
                .mockResolvedValueOnce([
                    makeDraft({ status: "generating", draftReply: "Reply", confidenceScore: 0.9 }),
                ])
                .mockResolvedValueOnce([makeEmail()]);
            vi.mocked(validateResponse).mockReturnValue([]);

            await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

            const payload = vi.mocked(QueueManager.addJob).mock.calls[0]![2];
            expect(payload).not.toHaveProperty("userContext.senderId");
            expect(payload).toHaveProperty("userContext.tenantId", TENANT_ID);
        });

        it("skips notification when the incoming email cannot be loaded, without throwing", async () => {
            const deps = makeDeps();
            vi.mocked(deps.getDataFromDb)
                .mockResolvedValueOnce([
                    makeDraft({ status: "generating", draftReply: "Reply", confidenceScore: 0.9 }),
                ])
                .mockResolvedValueOnce([]); // email lookup returns empty
            vi.mocked(validateResponse).mockReturnValue([]);

            const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

            await expect(
                runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps),
            ).resolves.not.toThrow();

            expect(QueueManager.addJob).not.toHaveBeenCalled();
            expect(warnSpy).toHaveBeenCalledWith(
                expect.stringContaining("incoming email not found for notification"),
            );
            warnSpy.mockRestore();
        });

        it("queue failure is swallowed — fire-and-forget semantics", async () => {
            const deps = makeDeps();
            vi.mocked(deps.getDataFromDb)
                .mockResolvedValueOnce([
                    makeDraft({ status: "generating", draftReply: "Reply", confidenceScore: 0.9 }),
                ])
                .mockResolvedValueOnce([makeEmail()]);
            vi.mocked(validateResponse).mockReturnValue([]);
            vi.mocked(QueueManager.addJob).mockRejectedValueOnce(
                new Error("Redis unreachable"),
            );

            const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

            await expect(
                runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps),
            ).resolves.not.toThrow();

            expect(errorSpy).toHaveBeenCalledWith(
                expect.stringContaining("Failed to enqueue draft-ready notification"),
                expect.anything(),
            );
            errorSpy.mockRestore();
        });

        it("does not enqueue notification when the draft is already past validation (idempotency)", async () => {
            const deps = makeDeps();
            vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "ready" })]);

            await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

            expect(QueueManager.addJob).not.toHaveBeenCalled();
        });
    });
});

// ─── Full pipeline status transitions ────────────────────────────────────────

describe("Full pipeline status transitions", () => {
    it("transitions through all stages: pending → classifying → classified → building_context → generating → validating → ready", async () => {
        const statusTransitions: string[] = [];

        const trackingUpdateItemFromDb = vi.fn((args: DraftUpdateArgs) => {
            const status = args.customUpdateField?.$set?.status;
            if (typeof status === "string" && status && args.category === "aiEmailDrafts") {
                statusTransitions.push(status);
            }
            return Promise.resolve({});
        });

        // Stage: classification
        const classifyDeps = makeDeps({ updateItemFromDb: trackingUpdateItemFromDb });
        vi.mocked(classifyDeps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(classifyDeps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce([makeEmail()]);

        vi.mocked(classifyIntent).mockResolvedValue({
            intent: "inquiry",
            intentConfidence: 0.9,
            detectedLanguage: "en",
            tokensUsed: 10,
        });

        await runClassification(makeJobData(), classifyDeps);

        // Stage: context build
        const contextDeps = makeDeps({ updateItemFromDb: trackingUpdateItemFromDb });
        const classifiedDraft = makeDraft({ status: "classified", intent: "inquiry" });
        vi.mocked(contextDeps.getDataFromDb)
            .mockResolvedValueOnce([classifiedDraft])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(buildContext).mockResolvedValue(makeContextData());
        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), contextDeps);

        // Stage: draft generation
        const genDeps = makeDeps({ updateItemFromDb: trackingUpdateItemFromDb });
        vi.mocked(genDeps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "building_context", contextSnapshot: makeContextData() })])
            .mockResolvedValueOnce(makeEmail())
            .mockResolvedValueOnce([makeTenant()]);

        vi.mocked(generateDraft).mockResolvedValue({
            draftReply: "Reply",
            summary: "Summary",
            suggestedActions: [],
            confidenceScore: 0.85,
        });
        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), genDeps);

        // Stage: validation
        const validDeps = makeDeps({ updateItemFromDb: trackingUpdateItemFromDb });
        vi.mocked(validDeps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "generating", draftReply: "Reply", confidenceScore: 0.85 }),
        ]);
        vi.mocked(validateResponse).mockReturnValue([]);
        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), validDeps);

        expect(statusTransitions).toContain("classifying");
        expect(statusTransitions).toContain("classified");
        expect(statusTransitions).toContain("building_context");
        expect(statusTransitions).toContain("generating");
        expect(statusTransitions).toContain("validating");
        expect(statusTransitions).toContain("ready");
        // Every pipeline write is pinned to the job's tenant.
        for (const [args] of trackingUpdateItemFromDb.mock.calls) {
            expect(args.filterValues?.tenantId, `${args.category} write`).toBe(TENANT_ID);
        }
    });
});

// ─── recoverStalledDrafts ─────────────────────────────────────────────────────

describe("recoverStalledDrafts", () => {
    it("returns early when no stalled drafts found", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
        expect(enqueueAiClassify).not.toHaveBeenCalled();
    });

    it("flags a never-recorded send as outcome-unknown when giving up on sending_in_progress", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "sending_in_progress", retryCount: 9, retryStage: "sending_in_progress" }),
        ]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                // Compare-and-set: never overwrites a draft just recorded as sent.
                filterValues: { tenantId: TENANT_ID, status: "sending_in_progress" },
                customUpdateField: expect.objectContaining({
                    $set: { status: "failed", errorMessage: expect.stringContaining("Send outcome unknown") },
                }),
            }),
        );
        expect(enqueueAiSendReply).not.toHaveBeenCalled();
    });

    it("reads every stalled draft, bypassing the DB_MAX_QUERY_LIMIT read cap", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([]);

        await recoverStalledDrafts(deps);

        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "aiEmailDrafts", unbounded: true }),
        );
    });

    it("re-enqueues AI_CLASSIFY for draft stuck in classifying", async () => {
        const deps = makeDeps();
        const stalledDraft = makeDraft({ status: "classifying", retryCount: 1, retryStage: "classifying" });
        vi.mocked(deps.getDataFromDb).mockResolvedValue([stalledDraft]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({ $set: { retryCount: 2, retryStage: "classifying" } }),
            }),
        );
        expect(vi.mocked(enqueueAiClassify)).toHaveBeenCalledWith(
            expect.objectContaining({ incomingEmailId: INCOMING_EMAIL_ID, tenantId: TENANT_ID }),
        );
    });

    it("re-enqueue write is a compare-and-set on the status, stage and count the sweep read", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "validating", retryCount: 3, retryStage: "generating", totalRetryCount: 5 }),
        ]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                filterValues: { tenantId: TENANT_ID, status: "validating", retryStage: "generating", retryCount: 3 },
                customUpdateField: expect.objectContaining({
                    $set: { retryCount: 1, retryStage: "validating" },
                    $inc: { totalRetryCount: 1 },
                }),
            }),
        );
        expect(enqueueAiValidate).toHaveBeenCalled();
    });

    it("does NOT re-enqueue a draft that moved on between the sweep read and the write", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([makeDraft({ status: "generating", retryCount: 1, retryStage: "generating" })]);
        vi.mocked(deps.updateItemFromDb).mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });

        await recoverStalledDrafts(deps);

        expect(enqueueAiGenerateDraft).not.toHaveBeenCalled();
        expect(releaseAiPipelineTenantSlot).not.toHaveBeenCalled();
    });

    it("marks failed once the total retries across stages reach the cap, even on a fresh stage", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            // Per-stage counter is 0 (new stage), but the draft has bounced 20 times in total.
            makeDraft({ status: "building_context", retryCount: 8, retryStage: "classifying", totalRetryCount: 20 }),
        ]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledTimes(1);
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                filterValues: { tenantId: TENANT_ID, status: "building_context" },
                customUpdateField: expect.objectContaining({
                    $set: { status: "failed", errorMessage: "Exceeded max total stalled retries across pipeline stages (20)" },
                }),
            }),
        );
        expect(enqueueAiBuildContext).not.toHaveBeenCalled();
    });

    it("still re-enqueues below the total cap (drafts without the counter count as 0)", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "building_context", retryCount: 0, retryStage: null, totalRetryCount: 19 }),
            { ...makeDraft({ status: "classifying" }), _id: { toString: () => "draft_legacy" }, totalRetryCount: undefined },
        ]);

        await recoverStalledDrafts(deps);

        expect(enqueueAiBuildContext).toHaveBeenCalled();
        expect(enqueueAiClassify).toHaveBeenCalled();
    });

    it("re-enqueues AI_BUILD_CONTEXT for draft stuck in building_context", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "building_context", retryCount: 2 }),
        ]);

        await recoverStalledDrafts(deps);

        expect(vi.mocked(enqueueAiBuildContext)).toHaveBeenCalledWith(
            expect.objectContaining({ draftId: DRAFT_ID }),
        );
    });

    it("re-enqueues AI_GENERATE_DRAFT for draft stuck in generating", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "generating", retryCount: 3 }),
        ]);

        await recoverStalledDrafts(deps);

        expect(vi.mocked(enqueueAiGenerateDraft)).toHaveBeenCalledWith(
            expect.objectContaining({ draftId: DRAFT_ID }),
        );
    });

    it("re-enqueues AI_VALIDATE for draft stuck in validating", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "validating", retryCount: 1 }),
        ]);

        await recoverStalledDrafts(deps);

        expect(vi.mocked(enqueueAiValidate)).toHaveBeenCalledWith(
            expect.objectContaining({ draftId: DRAFT_ID }),
        );
    });

    it("marks draft as failed when retryCount exceeds MAX_RETRY_COUNT (8)", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "classifying", retryCount: 9, retryStage: "classifying" }),
        ]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed" }),
                }),
            }),
        );
        expect(enqueueAiClassify).not.toHaveBeenCalled();
    });

    it("does not count retries spent in an earlier stage against a stalled send", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            // 9 retries were used while generating; the send stalled once.
            makeDraft({ status: "sending", retryCount: 9, retryStage: "generating" }),
        ]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledTimes(1);
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({ $set: { retryCount: 1, retryStage: "sending" } }),
            }),
        );
        expect(enqueueAiSendReply).toHaveBeenCalled();
    });

    it("processes multiple stalled drafts in one run", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ _id: { toString: () => "draft_1" }, status: "classifying", retryCount: 1 }),
            { ...makeDraft(), _id: { toString: () => "draft_2" }, status: "generating", retryCount: 2 },
        ]);

        await recoverStalledDrafts(deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledTimes(2);
        expect(vi.mocked(enqueueAiClassify)).toHaveBeenCalledTimes(1);
        expect(vi.mocked(enqueueAiGenerateDraft)).toHaveBeenCalledTimes(1);
    });

    it("queries using intermediate status list and updatedAt cutoff", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([]);

        await recoverStalledDrafts(deps);

        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "aiEmailDrafts",
                data: expect.objectContaining({
                    status: { $in: expect.arrayContaining(["classifying", "building_context", "generating", "validating", "regenerating", "sending"]) },
                    updatedAt: expect.objectContaining({ $lt: expect.any(Date) }),
                }),
            }),
        );
    });

    it("re-enqueues AI_GENERATE_DRAFT for draft stuck in regenerating", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "regenerating", retryCount: 1 }),
        ]);

        await recoverStalledDrafts(deps);

        expect(vi.mocked(enqueueAiGenerateDraft)).toHaveBeenCalledWith(
            expect.objectContaining({ incomingEmailId: INCOMING_EMAIL_ID, tenantId: TENANT_ID, draftId: DRAFT_ID }),
        );
    });

    it("re-enqueues AI_SEND_REPLY for draft stuck in sending", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValue([
            makeDraft({ status: "sending", retryCount: 2 }),
        ]);

        await recoverStalledDrafts(deps);

        expect(vi.mocked(enqueueAiSendReply)).toHaveBeenCalledWith(
            expect.objectContaining({ draftId: DRAFT_ID }),
        );
    });
});

// ─── runSendReply ─────────────────────────────────────────────────────────────

describe("runSendReply", () => {
    it("sends reply via Gmail and updates draft to sent on happy path", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "sending", draftReply: "Thank you for your inquiry." });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])                // draft load
            .mockResolvedValueOnce([makeEmail()])           // email load
            .mockResolvedValueOnce([makeIntegration()]);    // integration load

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "gmail_msg_001" });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).toHaveBeenCalledWith(
            expect.objectContaining({
                to: "client@example.com",
                body: "Thank you for your inquiry.",
                threadId: "thread_001",
            }),
        );
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        status: "sent",
                        sentMessageId: "gmail_msg_001",
                    }),
                }),
            }),
        );
    });

    it.each([
        ["comma-separated recipients in the angle brackets", "me@a.com, third@b.com"],
        ["semicolon-separated recipients", "me@a.com;third@b.com"],
        ["a bracketed address", "<me@a.com>"],
    ])("refuses to send when the stored sender is %s and fails the draft", async (_label, address) => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail({ from: { email: address, name: "X" } })])
            .mockResolvedValueOnce([makeIntegration()]);
        vi.mocked(needsRefresh).mockReturnValue(false);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed", errorMessage: "invalid recipient" }),
                }),
            }),
        );
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "incomingEmails", data: { aiDraftStatus: "failed" } }),
        );
    });

    it("syncs incomingEmail aiDraftStatus to sent", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "msg_002" });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "incomingEmails",
                data: { aiDraftStatus: "sent" },
            }),
        );
    });

    it("uses editedReply when available instead of draftReply", async () => {
        const deps = makeDeps();
        const draft = makeDraft({
            status: "sending",
            draftReply: "Original AI draft",
            editedReply: "User-edited reply",
        });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "msg_003" });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).toHaveBeenCalledWith(
            expect.objectContaining({ body: "User-edited reply" }),
        );
    });

    it("falls back to draftReply when editedReply is empty", async () => {
        const deps = makeDeps();
        const draft = makeDraft({
            status: "sending",
            draftReply: "Original AI draft",
            editedReply: "",
        });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "msg_004" });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).toHaveBeenCalledWith(
            expect.objectContaining({ body: "Original AI draft" }),
        );
    });

    // ─── Idempotency: sentMessageId guard ─────────────────────────────────

    it("skips sending when sentMessageId already exists (idempotency)", async () => {
        const deps = makeDeps();
        const draft = makeDraft({
            status: "sending",
            draftReply: "Reply",
            sentMessageId: "already_sent_123",
        });

        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([draft]);
        vi.mocked(deps.findOneAndUpdateInDb).mockResolvedValueOnce(null);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    // ─── Status guard ─────────────────────────────────────────────────────

    it("skips when draft is not in sending state", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "approved", draftReply: "Reply" }),
        ]);
        vi.mocked(deps.findOneAndUpdateInDb).mockResolvedValueOnce(null);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("skips when draft is already sent", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "sent", draftReply: "Reply", sentMessageId: "msg_x" }),
        ]);
        vi.mocked(deps.findOneAndUpdateInDb).mockResolvedValueOnce(null);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
    });

    // ─── Integration disconnect ───────────────────────────────────────────

    it("sets status to failed when integration credentials are missing", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([{ ...makeIntegration(), credentials: null }]);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed" }),
                }),
            }),
        );
    });

    it("sets status to failed when integration is not found", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([]);  // no integration

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed" }),
                }),
            }),
        );
    });

    // ─── Token refresh ────────────────────────────────────────────────────

    it("refreshes token when expired and sends with new credentials", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(true);
        vi.mocked(refreshAccessToken).mockResolvedValue({
            ok: true,
            tokens: { accessToken: "new_acc", refreshToken: "new_ref", tokenExpiry: Date.now() + 7200_000 },
        });
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "msg_refreshed" });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        // Should update integration credentials
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "emailIntegrations",
                data: expect.objectContaining({
                    credentials: expect.objectContaining({ accessToken: "new_acc" }),
                }),
            }),
        );
        // Should still send
        expect(sendGmailReply).toHaveBeenCalled();
    });

    it("sets status to failed when token refresh fails permanently", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(true);
        vi.mocked(refreshAccessToken).mockResolvedValue({
            ok: false,
            permanent: true,
            error: "Token revoked",
        });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        status: "failed",
                        errorMessage: "OAuth token permanently revoked",
                    }),
                }),
            }),
        );
    });

    // ─── No reply content ─────────────────────────────────────────────────

    it("sets status to failed when neither draftReply nor editedReply exist", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: null, editedReply: null })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed" }),
                }),
            }),
        );
    });

    // ─── Gmail API error ──────────────────────────────────────────────────

    it("sets status to failed when sendGmailReply throws", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockRejectedValue(new Error("Gmail API rate limit"));

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({
                        status: "failed",
                        errorMessage: "Gmail API rate limit",
                    }),
                }),
            }),
        );
    });

    it("syncs incomingEmail aiDraftStatus to failed on Gmail error", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockRejectedValue(new Error("Network error"));

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "incomingEmails",
                data: { aiDraftStatus: "failed" },
            }),
        );
    });

    // ─── Audit log capping ────────────────────────────────────────────────

    it("caps audit log at 50 entries via $slice", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "msg_audit" });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        // Find the update call for aiEmailDrafts (not incomingEmails)
        const draftUpdateCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            (call) => call[0].customUpdateField?.$push?.auditLog,
        );
        expect(draftUpdateCall).toBeDefined();
        expect(draftUpdateCall![0].customUpdateField.$push.auditLog.$slice).toBe(-50);
    });

    // ─── Draft not found ──────────────────────────────────────────────────

    it("returns early when draft is not found", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([]);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    // ─── Email not found ──────────────────────────────────────────────────

    it("sets status to failed when incoming email is not found", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([]);  // no email

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "failed" }),
                }),
            }),
        );
    });

    it("returns early without sending when findOneAndUpdateInDb returns null (concurrent job already claimed)", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "sending", draftReply: "Reply" }),
        ]);
        vi.mocked(deps.findOneAndUpdateInDb).mockResolvedValueOnce(null);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });

    // ─── Bug 0A: claim guard uses sentMessageId: null, not invalid status ─

    it("claim guard is one-shot: filters by tenant, sending status, sentMessageId and sendClaimedAt null", async () => {
        const deps = makeDeps();
        const draft = makeDraft({ status: "sending", draftReply: "Reply" });

        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([draft])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);

        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "msg_005" });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(deps.findOneAndUpdateInDb).toHaveBeenCalledWith(
            expect.objectContaining({
                filter: { _id: DRAFT_ID, tenantId: TENANT_ID, status: "sending", sentMessageId: null, sendClaimedAt: null },
                update: { status: "sending_in_progress", sendClaimedAt: expect.any(Date) },
            }),
        );
    });

    it("does not send again when a stale update put an already-claimed draft back to sending", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([
            makeDraft({ status: "sending", draftReply: "Reply", sendClaimedAt: new Date() }),
        ]);
        // DB rejects the claim because sendClaimedAt is already set
        vi.mocked(deps.findOneAndUpdateInDb).mockResolvedValueOnce(null);

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });
});

// ─── Send persistence after a successful provider send ───────────────────────

describe("runSendReply — recording a completed send", () => {
    function mockSendableDraft(deps: OrchestratorDeps): void {
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);
        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "gmail_sent_1" });
    }

    function draftStatusWrites(deps: OrchestratorDeps): unknown[] {
        return vi.mocked(deps.updateItemFromDb).mock.calls
            .map(([args]) => args)
            .filter((args) => args.category === "aiEmailDrafts")
            .map((args) => {
                const set = args.customUpdateField?.$set;
                return typeof set === "object" && set !== null && "status" in set ? set.status : undefined;
            });
    }

    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it("records sentMessageId with a minimal write when the audited sent write fails, never marking failed", async () => {
        const deps = makeDeps();
        mockSendableDraft(deps);
        vi.mocked(deps.updateItemFromDb).mockImplementation(async (args) => {
            if (args.category === "aiEmailDrafts") throw new Error("write conflict");
            return {};
        });

        await runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps);

        expect(sendGmailReply).toHaveBeenCalledTimes(1);
        expect(deps.findOneAndUpdateInDb).toHaveBeenLastCalledWith(
            expect.objectContaining({
                filter: { _id: DRAFT_ID, tenantId: TENANT_ID },
                update: expect.objectContaining({ status: "sent", sentMessageId: "gmail_sent_1" }),
            }),
        );
        expect(draftStatusWrites(deps)).not.toContain("failed");
        expect(console.error).toHaveBeenCalledWith(
            expect.stringContaining(`Draft ${DRAFT_ID} (tenant ${TENANT_ID}) was SENT`),
            "write conflict",
        );
    });

    it("throws without marking failed when no sent marker can be written (retry then skips on the held claim)", async () => {
        const deps = makeDeps();
        mockSendableDraft(deps);
        vi.mocked(deps.updateItemFromDb).mockRejectedValue(new Error("db down"));
        vi.mocked(deps.findOneAndUpdateInDb)
            .mockResolvedValueOnce({ _id: DRAFT_ID }) // send claim
            .mockRejectedValueOnce(new Error("db down")); // minimal sent write

        await expect(
            runSendReply(makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID }), deps),
        ).rejects.toThrow("db down");

        expect(sendGmailReply).toHaveBeenCalledTimes(1);
        expect(draftStatusWrites(deps)).not.toContain("failed");
    });
});

// ─── Tenant guard: job payload tenantId forms ────────────────────────────────

describe("pipeline tenant guard", () => {
    /** Shape of a bson ObjectId for idToString: `_id` is itself, toString is hex. */
    function makeObjectIdLike(hex: string): object {
        const oid = { toString: () => hex, get _id(): object { return oid; } };
        return oid;
    }

    it.each([
        ["a hex string", TENANT_ID],
        ["an ObjectId", makeObjectIdLike(TENANT_ID)],
    ])("records the sent reply when the job tenantId is %s", async (_label, tenantId) => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "sending", draftReply: "Reply" })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeIntegration()]);
        vi.mocked(needsRefresh).mockReturnValue(false);
        vi.mocked(sendGmailReply).mockResolvedValue({ messageId: "gmail_sent_2" });

        await runSendReply(
            makeJobData({ type: "AI_SEND_REPLY", draftId: DRAFT_ID, tenantId: tenantId as string }),
            deps,
        );

        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "aiEmailDrafts",
                filterValues: { tenantId: TENANT_ID },
                customUpdateField: expect.objectContaining({
                    $set: expect.objectContaining({ status: "sent", sentMessageId: "gmail_sent_2" }),
                }),
            }),
        );
    });

    it("rejects a tenantId that is not an ObjectId before writing", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([]); // integration disconnected

        await expect(
            runClassification(makeJobData({ tenantId: "not-a-tenant" }), deps),
        ).rejects.toThrow("without a valid tenantId");
        expect(deps.updateItemFromDb).not.toHaveBeenCalled();
    });
});

// ─── Phase 0 Bug 0B: Extended guard coverage ─────────────────────────────────

describe("Phase 0 Bug 0B: guards skip drafts in previously-missing statuses", () => {
    it("runContextBuild skips draft in approved status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "approved" })]);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).not.toHaveBeenCalled();
    });

    it("runContextBuild skips draft in sent status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "sent" })]);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).not.toHaveBeenCalled();
    });

    it("runContextBuild skips draft in rejected status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "rejected" })]);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).not.toHaveBeenCalled();
    });

    it("runContextBuild skips draft in failed status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "failed" })]);

        await runContextBuild(makeJobData({ type: "AI_BUILD_CONTEXT", draftId: DRAFT_ID }), deps);

        expect(buildContext).not.toHaveBeenCalled();
    });

    it("runDraftGeneration skips draft in approved status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "approved" })]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).not.toHaveBeenCalled();
    });

    it("runDraftGeneration skips draft in sent status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "sent" })]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).not.toHaveBeenCalled();
    });

    it("runDraftGeneration skips draft in rejected status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "rejected" })]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(generateDraft).not.toHaveBeenCalled();
    });

    it("runValidation skips draft in approved status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "approved" })]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(validateResponse).not.toHaveBeenCalled();
    });

    it("runValidation skips draft in sent status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "sent" })]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(validateResponse).not.toHaveBeenCalled();
    });

    it("runValidation skips draft in sending status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "sending" })]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(validateResponse).not.toHaveBeenCalled();
    });

    it("runValidation skips draft in failed status", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status: "failed" })]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        expect(validateResponse).not.toHaveBeenCalled();
    });
});

// ─── recoverStalledDrafts — fairness slot release ─────────────────────────────

describe("recoverStalledDrafts — tenant fairness slot release", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("releases tenant slot before re-enqueueing each recovered draft", async () => {
        const deps = makeDeps();
        const stalledDraft = makeDraft({ status: "classifying" });
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([stalledDraft]);

        await recoverStalledDrafts(deps);

        expect(releaseAiPipelineTenantSlot).toHaveBeenCalledWith(TENANT_ID);
        expect(enqueueAiClassify).toHaveBeenCalled();
    });

    it("releases slot before re-enqueueing for every intermediate status", async () => {
        const statusToEnqueue: Array<[AiDraftStatus, (...args: never[]) => Promise<void>]> = [
            ["building_context", enqueueAiBuildContext],
            ["generating", enqueueAiGenerateDraft],
            ["validating", enqueueAiValidate],
            ["sending", enqueueAiSendReply],
        ];

        for (const [status, enqueueFn] of statusToEnqueue) {
            vi.clearAllMocks();
            const deps = makeDeps();
            vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([makeDraft({ status })]);

            await recoverStalledDrafts(deps);

            expect(releaseAiPipelineTenantSlot).toHaveBeenCalledWith(TENANT_ID);
            expect(enqueueFn).toHaveBeenCalled();
        }
    });

    it("still re-enqueues if slot release fails (non-blocking)", async () => {
        const deps = makeDeps();
        const stalledDraft = makeDraft({ status: "classifying" });
        vi.mocked(deps.getDataFromDb).mockResolvedValueOnce([stalledDraft]);
        vi.mocked(releaseAiPipelineTenantSlot).mockRejectedValueOnce(new Error("Redis unavailable"));

        // Should NOT throw — slot release failure is non-blocking
        await expect(recoverStalledDrafts(deps)).resolves.not.toThrow();

        // Still re-enqueues despite release failure
        expect(enqueueAiClassify).toHaveBeenCalled();
    });
});

// ─── Prompt size budget and leak-check sources ───────────────────────────────

describe("prompt size budget (AI_LLM_MAX_INPUT_CHARS) and leak-check sources", () => {
    afterEach(() => {
        delete process.env.AI_LLM_MAX_INPUT_CHARS;
    });

    function draftPromptChars(params: DraftGeneratorParams): number {
        const prompt = buildGenerationPrompt(buildDraftGenerateInput(params));
        return prompt.system.length + prompt.user.length;
    }

    it("classifies on a body capped at classifyMaxBodyChars and a capped subject", async () => {
        const deps = makeDeps();
        vi.mocked(deps.addItemToDb).mockResolvedValue(makeDraft());
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([{ _id: INTEGRATION_ID, status: "connected" }])
            .mockResolvedValueOnce(makeEmail({ bodyText: "word ".repeat(600), subject: "s".repeat(5000) }));
        vi.mocked(classifyIntent).mockResolvedValue({ intent: "inquiry", intentConfidence: 0.9, detectedLanguage: "en", tokensUsed: 1 });

        await runClassification(makeJobData(), deps);

        const [input] = vi.mocked(classifyIntent).mock.calls[0]!;
        const [kept, marker] = input.body.split("\n\n[Message truncated");
        expect(kept!.length).toBeLessThanOrEqual(mockAiConfig.classifyMaxBodyChars);
        expect(marker).toContain("of 2999 characters");
        expect(input.subject).toHaveLength(MAX_PROMPT_SUBJECT_CHARS);
    });

    it("fits the draft prompt into the budget, dropping thread history first", async () => {
        process.env.AI_LLM_MAX_INPUT_CHARS = "8000";
        const deps = makeDeps();
        const contextSnapshot: ContextData = {
            ...makeContextData(),
            contactInfo: { email: "client@example.com", displayName: "Client" },
            categories: [{ category: "repairs", items: [{ description: "n".repeat(400) }] }],
            threadHistory: Array.from({ length: 5 }, (_, i) => ({
                subject: `Earlier ${i}`,
                from: "client@example.com",
                snippet: "h".repeat(1500),
                receivedAt: new Date("2026-01-01"),
            })),
        };
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "building_context", contextSnapshot })])
            .mockResolvedValueOnce([makeEmail({ bodyText: "Can we book June 5?" })])
            .mockResolvedValueOnce([makeTenant()]);
        vi.mocked(generateDraft).mockResolvedValue({ draftReply: "ok", summary: "s", suggestedActions: [], confidenceScore: 0.9 });

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        const [params] = vi.mocked(generateDraft).mock.calls[0]!;
        expect(draftPromptChars(params)).toBeLessThanOrEqual(8000);
        expect(params.contextData.threadHistory.length).toBeLessThan(5);
        expect(params.contextData.categories).toEqual(contextSnapshot.categories);
        expect(params.email.body).toBe("Can we book June 5?");
    });

    it("fails the draft without spending LLM budget when even the fixed prompt does not fit", async () => {
        process.env.AI_LLM_MAX_INPUT_CHARS = "8000";
        const deps = makeDeps({
            pipelineConfig: { ...mockPipelineConfig, toneInstructions: { workshop: "t".repeat(9000) } },
        });
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([makeDraft({ status: "building_context", contextSnapshot: makeContextData() })])
            .mockResolvedValueOnce([makeEmail()])
            .mockResolvedValueOnce([makeTenant()]);

        await runDraftGeneration(makeJobData({ type: "AI_GENERATE_DRAFT", draftId: DRAFT_ID }), deps);

        expect(consumeTenantLlmBudget).not.toHaveBeenCalled();
        expect(generateDraft).not.toHaveBeenCalled();
        expect(deps.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                customUpdateField: expect.objectContaining({ $set: expect.objectContaining({ status: "failed" }) }),
            }),
        );
    });

    it("flags a phone the sender wrote only past the body cap (the model never saw it)", async () => {
        const deps = makeDeps();
        vi.mocked(deps.getDataFromDb)
            .mockResolvedValueOnce([
                makeDraft({ status: "generating", draftReply: "Sure, we will call you at 555-867-5309.", confidenceScore: 0.9, contextSnapshot: makeContextData() }),
            ])
            .mockResolvedValueOnce([makeEmail({ bodyText: `${"word ".repeat(600)}Call me at 555-867-5309.` })])
            .mockResolvedValueOnce([makeTenant()]);
        vi.mocked(validateResponse).mockReturnValue([]);

        await runValidation(makeJobData({ type: "AI_VALIDATE", draftId: DRAFT_ID }), deps);

        const readyCall = vi.mocked(deps.updateItemFromDb).mock.calls.find(
            ([args]) => args.customUpdateField?.$set?.status === "ready",
        );
        const stored: string[] = readyCall![0].customUpdateField.$set.policyViolations;
        expect(stored).toHaveLength(1);
        expect(stored[0]).toContain("5558675309");
    });
});
