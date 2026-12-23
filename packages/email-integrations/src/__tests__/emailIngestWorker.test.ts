import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Hoisted mocks ---

const mockRegisterWorker = vi.hoisted(() =>
    vi.fn<(queueName: string, processor: JobProcessor, concurrency?: number) => void>()
);
const mockSecureBroadcast = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockRefreshAccessToken = vi.hoisted(() => vi.fn());
const mockRegisterWatch = vi.hoisted(() => vi.fn());
const mockRenewWatch = vi.hoisted(() => vi.fn());
const mockFetchHistorySince = vi.hoisted(() => vi.fn());
const mockNormalizeMessage = vi.hoisted(() => vi.fn());
const mockNotifyDisconnected = vi.hoisted(() => vi.fn());
const mockNeedsRefresh = vi.hoisted(() => vi.fn());
const mockRenewExpiringWatches = vi.hoisted(() => vi.fn());
const mockIsAutomatedEmail = vi.hoisted(() => vi.fn());
const mockMessagesGet = vi.hoisted(() => vi.fn());
const mockSetCredentials = vi.hoisted(() => vi.fn());
const mockRunConfigActions = vi.hoisted(() => vi.fn());

vi.mock("@moix197/server-helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/server-helpers")>()),
    runConfigActions: mockRunConfigActions,
    executeSideEffects: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@moix197/helpers/src/secureBroadcast", () => ({
    secureBroadcast: mockSecureBroadcast,
}));

vi.mock("@moix197/queue/server", () => ({
    QueueManager: { registerWorker: mockRegisterWorker },
}));

vi.mock("../providers/gmail/client", () => ({
    buildGmailOAuth2Client: vi.fn().mockReturnValue({ setCredentials: mockSetCredentials }),
}));

vi.mock("../providers/gmail/oauth", () => ({
    refreshAccessToken: mockRefreshAccessToken,
}));

vi.mock("../providers/gmail/watchManager", () => ({
    registerWatch: mockRegisterWatch,
    renewWatch: mockRenewWatch,
}));

vi.mock("../providers/gmail/historyFetcher", () => ({
    fetchHistorySince: mockFetchHistorySince,
}));

vi.mock("../providers/gmail/messageNormalizer", () => ({
    normalizeMessage: mockNormalizeMessage,
}));

vi.mock("../providers/gmail/notifyDisconnected", () => ({
    notifyDisconnected: mockNotifyDisconnected,
}));

vi.mock("../helpers/token", () => ({
    needsRefresh: mockNeedsRefresh,
}));

vi.mock("../renewExpiringWatches", () => ({
    renewExpiringWatches: mockRenewExpiringWatches,
}));

vi.mock("../helpers/isAutomatedEmail", () => ({
    isAutomatedEmail: mockIsAutomatedEmail,
}));

vi.mock("googleapis", () => ({
    google: {
        gmail: vi.fn().mockReturnValue({
            users: {
                messages: { get: mockMessagesGet },
            },
        }),
    },
}));

import { initializeEmailIngestWorker } from "../workers/emailIngestWorker";
import type { JobProcessor, QueueJob } from "@moix197/queue";
import type { OAuthTokens } from "../config";
import type { NormalizedEmail } from "../providers/gmail/messageNormalizer";
import type {
    EmailIntegration,
    SendEmailsFn,
    UpdateItemFromDbFn,
} from "../types";

// --- Fixtures ---

const INTEGRATION_ID = "int1";
const TENANT_ID = "tenant1";
const HISTORY_ID = "push_history_99";

function makeCredentials(overrides: Partial<OAuthTokens> = {}): OAuthTokens {
    return {
        accessToken: "access_token",
        refreshToken: "refresh_token",
        tokenExpiry: Date.now() + 3600_000,
        ...overrides,
    };
}

function makeIntegration(overrides: Partial<EmailIntegration> = {}): EmailIntegration {
    return {
        _id: { toString: () => INTEGRATION_ID },
        tenantId: { toString: () => TENANT_ID },
        email: overrides.email ?? "test@gmail.com",
        provider: "gmail",
        status: overrides.status ?? "connected",
        credentials: overrides.credentials ?? makeCredentials(),
        historyId: overrides.historyId ?? "base_history",
        watchExpiry: overrides.watchExpiry ?? new Date(Date.now() + 7 * 86400_000),
        syncStatus: "ok",
        ...overrides,
    };
}

function makeNormalizedMessage(overrides: Partial<NormalizedEmail> = {}): NormalizedEmail {
    return {
        messageId: "gmail_msg1",
        threadId: "thread1",
        from: { email: "sender@example.com", name: "Sender" },
        to: [{ email: "test@gmail.com", name: "Test" }],
        subject: "Hello",
        bodyText: "Body text",
        bodyHtml: "<p>Body</p>",
        snippet: "Hello...",
        receivedAt: new Date(),
        historyId: HISTORY_ID,
        rawMetadata: {
            labelIds: ["INBOX"],
            rawHeaders: { From: "", To: "", Subject: "", "Message-ID": "", Date: "" },
            contentTypes: [],
        },
        ...overrides,
    };
}

function makeConfig(overrides: Partial<{
    integrations: EmailIntegration[];
}> = {}) {
    const integrations = overrides.integrations ?? [makeIntegration()];
    return {
        getDataFromDb: vi.fn().mockResolvedValue(integrations),
        updateItemFromDb: vi.fn<UpdateItemFromDbFn>().mockResolvedValue(undefined),
        addItemToDb: vi.fn().mockResolvedValue(undefined),
        sendEmails: vi.fn<SendEmailsFn>().mockResolvedValue(undefined),
        models: {},
    };
}

// `data` is raw queue input, so it stays unknown here.
function makeJob(id: string, data: unknown): QueueJob<unknown> {
    return { id, name: "email-ingest", data, moveToDelayed: vi.fn() };
}

// Extracts the registered worker callback after calling initializeEmailIngestWorker
function registerAndGetCallback(config: ReturnType<typeof makeConfig>) {
    initializeEmailIngestWorker(config);
    expect(mockRegisterWorker).toHaveBeenCalledWith("email_ingest", expect.any(Function));
    return mockRegisterWorker.mock.calls[mockRegisterWorker.mock.calls.length - 1]![1];
}

describe("emailIngestWorker — EMAIL_INGEST job type", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Sensible defaults for most tests
        mockNeedsRefresh.mockReturnValue(false); // token is fresh
        mockIsAutomatedEmail.mockReturnValue({ automated: false }); // not automated by default
        mockFetchHistorySince.mockResolvedValue({ messageIds: ["gmail_msg1"] });
        mockNormalizeMessage.mockReturnValue(makeNormalizedMessage());
        mockMessagesGet.mockResolvedValue({ data: { id: "gmail_msg1" } });
        mockNotifyDisconnected.mockResolvedValue(undefined);
        mockRenewExpiringWatches.mockResolvedValue(undefined);
    });

    it("happy path: fetches history, inserts message, advances historyId", async () => {
        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        // Message inserted
        expect(config.addItemToDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "incomingEmails",
                data: expect.objectContaining({
                    tenantId: TENANT_ID,
                    integrationId: INTEGRATION_ID,
                    provider: "gmail",
                    ingestionStatus: "ingested",
                }),
            })
        );

        // historyId advanced + syncStatus cleared
        const finalUpdate = config.updateItemFromDb.mock.calls.find(
            (c) => c[0]?.data?.historyId === HISTORY_ID && c[0]?.data?.syncStatus === "ok"
        );
        expect(finalUpdate).toBeDefined();
        // Every integration write is pinned to the loaded integration's tenant.
        for (const [args] of config.updateItemFromDb.mock.calls) {
            expect(args.filterValues).toEqual({ tenantId: TENANT_ID });
        }
    });

    it("pins the integration lookup to the job's tenant when the push resolved one", async () => {
        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID, tenantId: TENANT_ID }));

        expect(config.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "emailIntegrations",
                data: { _id: INTEGRATION_ID, status: "connected", tenantId: TENANT_ID },
            }),
        );
    });

    it("returns early when integration is not found or disconnected", async () => {
        const config = makeConfig({ integrations: [] });
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(config.addItemToDb).not.toHaveBeenCalled();
        expect(config.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("renews watch inline when watchExpiry is in the past", async () => {
        const pastExpiry = new Date(Date.now() - 1000);
        const watchResult = {
            historyId: "renewed_history",
            watchExpiry: new Date(Date.now() + 7 * 86400_000),
        };
        mockRegisterWatch.mockResolvedValueOnce(watchResult);

        const config = makeConfig({
            integrations: [makeIntegration({ watchExpiry: pastExpiry })],
        });
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(mockRegisterWatch).toHaveBeenCalledTimes(1);
        expect(config.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    historyId: "renewed_history",
                    watchExpiry: watchResult.watchExpiry,
                }),
            })
        );
    });

    it("continues processing even if inline watch renewal fails", async () => {
        const pastExpiry = new Date(Date.now() - 1000);
        mockRegisterWatch.mockRejectedValueOnce(new Error("Watch renewal failed"));

        const config = makeConfig({
            integrations: [makeIntegration({ watchExpiry: pastExpiry })],
        });
        const handler = registerAndGetCallback(config);

        // Should not throw; continues to fetch history
        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(mockFetchHistorySince).toHaveBeenCalled();
    });

    it("refreshes token when needsRefresh returns true", async () => {
        mockNeedsRefresh.mockReturnValue(true);
        const newCredentials = makeCredentials({ accessToken: "new_access" });
        mockRefreshAccessToken.mockResolvedValueOnce({ ok: true, tokens: newCredentials });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(mockRefreshAccessToken).toHaveBeenCalledWith("refresh_token");
        // Credentials saved to DB
        expect(config.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ credentials: newCredentials }),
            })
        );
    });

    it("permanent token failure → marks disconnected, notifies owner, does not retry", async () => {
        mockNeedsRefresh.mockReturnValue(true);
        mockRefreshAccessToken.mockResolvedValueOnce({
            ok: false,
            permanent: true,
            error: "invalid_grant",
        });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        // Must not throw (return, not throw)
        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        // Integration marked disconnected
        expect(config.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    status: "disconnected",
                    disconnectReason: "token_revoked",
                }),
            })
        );
        // Owner notified
        expect(mockNotifyDisconnected).toHaveBeenCalledWith(
            TENANT_ID,
            "test@gmail.com",
            expect.objectContaining({ getDataFromDb: config.getDataFromDb })
        );
        // No message processing
        expect(config.addItemToDb).not.toHaveBeenCalled();
    });

    it("transient token failure → throws so BullMQ can retry", async () => {
        mockNeedsRefresh.mockReturnValue(true);
        mockRefreshAccessToken.mockResolvedValueOnce({
            ok: false,
            permanent: false,
            error: "service_unavailable",
        });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await expect(
            handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }))
        ).rejects.toThrow("Token refresh failed (transient)");

        expect(config.addItemToDb).not.toHaveBeenCalled();
        expect(mockNotifyDisconnected).not.toHaveBeenCalled();
    });

    it("idempotency: silently skips duplicate message (code 11000)", async () => {
        const dupError = Object.assign(new Error("Duplicate key"), { code: 11000 });
        const config = makeConfig();
        config.addItemToDb.mockRejectedValueOnce(dupError);
        const handler = registerAndGetCallback(config);

        // Should not throw
        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        // historyId still advanced
        const finalUpdate = config.updateItemFromDb.mock.calls.find(
            (c) => c[0]?.data?.historyId === HISTORY_ID
        );
        expect(finalUpdate).toBeDefined();
    });

    it("rethrows non-duplicate addItemToDb errors", async () => {
        const dbError = new Error("Connection lost");
        const config = makeConfig();
        config.addItemToDb.mockRejectedValueOnce(dbError);
        const handler = registerAndGetCallback(config);

        await expect(
            handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }))
        ).rejects.toThrow("Connection lost");
    });

    it("processes all messageIds from history (pagination scenario)", async () => {
        mockFetchHistorySince.mockResolvedValueOnce({
            messageIds: ["msg1", "msg2", "msg3"],
        });
        mockMessagesGet.mockResolvedValue({ data: { id: "some_msg" } });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(config.addItemToDb).toHaveBeenCalledTimes(3);
    });

    it("returns early on needsResync watchUpdate without processing messages", async () => {
        mockFetchHistorySince.mockResolvedValueOnce({
            messageIds: [],
            watchUpdate: {
                historyId: "new_h",
                watchExpiry: new Date(Date.now() + 7 * 86400_000),
                syncStatus: "needsResync",
            },
        });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(config.addItemToDb).not.toHaveBeenCalled();
        // watchUpdate fields saved
        expect(config.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ syncStatus: "needsResync" }),
            })
        );
    });

    it("throws on syncError watchUpdate so BullMQ can retry", async () => {
        mockFetchHistorySince.mockResolvedValueOnce({
            messageIds: [],
            watchUpdate: {
                historyId: "h",
                watchExpiry: new Date(0),
                syncStatus: "syncError",
            },
        });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await expect(
            handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }))
        ).rejects.toThrow("Watch sync error");
    });

    it("skips automated email with listUnsubscribe — addItemToDb NOT called", async () => {
        mockIsAutomatedEmail.mockReturnValue({ automated: true, reason: "listUnsubscribe" });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(config.addItemToDb).not.toHaveBeenCalled();
    });

    it("skips automated email from noreply sender — addItemToDb NOT called", async () => {
        mockIsAutomatedEmail.mockReturnValue({ automated: true, reason: "automatedSender" });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(config.addItemToDb).not.toHaveBeenCalled();
    });

    it("stores non-automated email normally", async () => {
        mockIsAutomatedEmail.mockReturnValue({ automated: false });

        const config = makeConfig();
        config.addItemToDb.mockResolvedValue({ _id: { toString: () => "inserted1" } });
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(config.addItemToDb).toHaveBeenCalledTimes(1);
    });

    it("mixed batch: only non-automated emails are stored", async () => {
        mockFetchHistorySince.mockResolvedValueOnce({
            messageIds: ["msg1", "msg2", "msg3"],
        });
        mockMessagesGet.mockResolvedValue({ data: { id: "some_msg" } });
        // msg1 automated, msg2 normal, msg3 normal
        mockIsAutomatedEmail
            .mockReturnValueOnce({ automated: true, reason: "listId" })
            .mockReturnValueOnce({ automated: false })
            .mockReturnValueOnce({ automated: false });

        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(config.addItemToDb).toHaveBeenCalledTimes(2);
    });

    it("sets syncStatus ok on final historyId update after successful ingest", async () => {
        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        const lastUpdate = config.updateItemFromDb.mock.calls[config.updateItemFromDb.mock.calls.length - 1]![0];
        expect(lastUpdate.data.syncStatus).toBe("ok");
        expect(lastUpdate.data.historyId).toBe(HISTORY_ID);
    });
});

describe("emailIngestWorker — gmail-watch-renewal job type", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockRenewExpiringWatches.mockResolvedValue(undefined);
    });

    it("calls renewExpiringWatches with correct dependencies", async () => {
        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j2", { type: "gmail-watch-renewal" }));

        expect(mockRenewExpiringWatches).toHaveBeenCalledWith(
            expect.objectContaining({
                getDataFromDb: config.getDataFromDb,
                updateItemFromDb: config.updateItemFromDb,
                models: config.models,
            })
        );
    });

    it("dispatches by jobType field as well as type field", async () => {
        const config = makeConfig();
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j3", { jobType: "gmail-watch-renewal" }));

        expect(mockRenewExpiringWatches).toHaveBeenCalledTimes(1);
    });
});

describe("emailIngestWorker — afterNew hook lookups", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockNeedsRefresh.mockReturnValue(false);
        mockIsAutomatedEmail.mockReturnValue({ automated: false });
        mockFetchHistorySince.mockResolvedValue({ messageIds: ["gmail_msg1"] });
        mockNormalizeMessage.mockReturnValue(makeNormalizedMessage());
        mockMessagesGet.mockResolvedValue({ data: { id: "gmail_msg1" } });
        mockRunConfigActions.mockResolvedValue({ resultValues: {}, sideEffects: [] });
    });

    it("pins hook reads of tenant-scoped models to the integration's tenant", async () => {
        const config = { ...makeConfig(), afterNewHooks: [{ type: "scheduleJob" as const, queue: "q", jobName: "J" }] };
        config.addItemToDb.mockResolvedValue({ _id: { toString: () => "email1" }, tenantId: TENANT_ID });
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        const getCb = mockRunConfigActions.mock.calls[0]![0].getCb;
        config.getDataFromDb.mockClear();
        const projects = { schema: { path: (p: string) => (p === "tenantId" ? {} : undefined) } };
        await getCb({ category: "projects", data: { _id: "p1", tenantId: "other" }, models: { projects } });

        expect(config.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: "p1", tenantId: TENANT_ID } }),
        );
    });
});

describe("emailIngestWorker — tenant feature gate (gmail off)", () => {
    const BILLED_TENANT = "tenant_weddings";
    const GMAIL_OFF_TENANT = "tenant_poc_a";
    const isTenantFeatureEnabled = vi.fn(async (tenantId: string) => tenantId !== GMAIL_OFF_TENANT);

    function integrationOf(tenantId: string, id: string): EmailIntegration {
        return makeIntegration({ _id: { toString: () => id }, tenantId: { toString: () => tenantId }, watchExpiry: new Date(Date.now() - 1000) });
    }

    beforeEach(() => {
        vi.clearAllMocks();
        mockNeedsRefresh.mockReturnValue(false);
        mockIsAutomatedEmail.mockReturnValue({ automated: false });
        mockFetchHistorySince.mockResolvedValue({ messageIds: ["gmail_msg1"] });
        mockNormalizeMessage.mockReturnValue(makeNormalizedMessage());
        mockMessagesGet.mockResolvedValue({ data: { id: "gmail_msg1" } });
        mockRegisterWatch.mockResolvedValue({ historyId: "h", watchExpiry: new Date(Date.now() + 86400_000) });
        mockRenewWatch.mockResolvedValue({ historyId: "h", watchExpiry: new Date(Date.now() + 86400_000) });
    });

    it("ingest for a tenant without gmail: no fetch, no write, resolves", async () => {
        const config = { ...makeConfig({ integrations: [integrationOf(GMAIL_OFF_TENANT, INTEGRATION_ID)] }), isTenantFeatureEnabled };
        const handler = registerAndGetCallback(config);

        await expect(handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }))).resolves.toBeUndefined();

        expect(isTenantFeatureEnabled).toHaveBeenCalledWith(GMAIL_OFF_TENANT);
        expect(mockFetchHistorySince).not.toHaveBeenCalled();
        expect(mockRegisterWatch).not.toHaveBeenCalled();
        expect(config.addItemToDb).not.toHaveBeenCalled();
        expect(config.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("ingest for a tenant with gmail: fetches history once", async () => {
        const config = { ...makeConfig({ integrations: [integrationOf(BILLED_TENANT, INTEGRATION_ID)] }), isTenantFeatureEnabled };
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j1", { type: "EMAIL_INGEST", integrationId: INTEGRATION_ID, historyId: HISTORY_ID }));

        expect(mockFetchHistorySince).toHaveBeenCalledTimes(1);
        expect(config.addItemToDb).toHaveBeenCalledTimes(1);
    });

    it("watch renewal skips integrations of tenants without gmail (their watch lapses)", async () => {
        const actual = await vi.importActual<typeof import("../renewExpiringWatches")>("../renewExpiringWatches");
        mockRenewExpiringWatches.mockImplementation(actual.renewExpiringWatches);
        const integrations = [integrationOf(BILLED_TENANT, "int_w"), integrationOf(GMAIL_OFF_TENANT, "int_p")];
        const config = { ...makeConfig({ integrations }), isTenantFeatureEnabled };
        const handler = registerAndGetCallback(config);

        await handler(makeJob("j2", { jobType: "gmail-watch-renewal" }));

        expect(mockRenewWatch).toHaveBeenCalledTimes(1);
        expect(config.updateItemFromDb).toHaveBeenCalledTimes(1);
        expect(config.updateItemFromDb).toHaveBeenCalledWith(expect.objectContaining({ id: "int_w" }));
    });
});
