import { describe, it, expect, vi, beforeEach } from "vitest";

// --- Hoisted mocks (must precede vi.mock calls) ---

const mockVerifyIdToken = vi.hoisted(() => vi.fn());
const mockDecodePubSubPayload = vi.hoisted(() => vi.fn());
const mockEnqueueEmailIngest = vi.hoisted(() => vi.fn());

// OAuth2Client must be a real constructable function — arrow functions can't be used with `new`
const MockOAuth2Client = vi.hoisted(() =>
    vi.fn(function (this: { verifyIdToken?: unknown }) {
        this.verifyIdToken = mockVerifyIdToken;
    })
);

vi.mock("google-auth-library", () => ({
    OAuth2Client: MockOAuth2Client,
}));

vi.mock("@moix197/email-integrations/server", () => ({
    decodePubSubPayload: mockDecodePubSubPayload,
    enqueueEmailIngest: mockEnqueueEmailIngest,
}));

import { handleGmailPush } from "../../../../apps/base-app/src/app/api/webhooks/gmail/push/handler";

// --- Helpers ---

const PUSH_SERVICE_ACCOUNT = "gmail-push@my-project.iam.gserviceaccount.com";

function makeTicket(claims: Record<string, unknown> = {}) {
    return {
        getPayload: () => ({ email: PUSH_SERVICE_ACCOUNT, email_verified: true, ...claims }),
    };
}

function makePubSubBody(email: string, historyId: string): string {
    const data = Buffer.from(JSON.stringify({ emailAddress: email, historyId })).toString("base64");
    return JSON.stringify({ message: { data } });
}

function makeIntegration(id = "int1") {
    return { _id: { toString: () => id } };
}

function makeDeps(overrides: {
    integrations?: Array<ReturnType<typeof makeIntegration>>;
    getDataFromDbError?: Error;
    pubsubAudience?: string;
    pubsubServiceAccount?: string;
} = {}) {
    return {
        getDataFromDb: overrides.getDataFromDbError
            ? vi.fn().mockRejectedValue(overrides.getDataFromDbError)
            : vi.fn().mockResolvedValue(overrides.integrations ?? [makeIntegration()]),
        models: {},
        pubsubAudience: overrides.pubsubAudience ?? "https://example.com/api/webhooks/gmail/push",
        pubsubServiceAccount: overrides.pubsubServiceAccount ?? PUSH_SERVICE_ACCOUNT,
    };
}

describe("handleGmailPush", () => {
    const validBody = makePubSubBody("connected@gmail.com", "999");
    const validAuthHeader = "Bearer valid_token";

    beforeEach(() => {
        vi.clearAllMocks();
        // Default: OIDC passes, decode returns valid message
        mockVerifyIdToken.mockResolvedValue(makeTicket());
        mockDecodePubSubPayload.mockReturnValue({
            emailAddress: "connected@gmail.com",
            historyId: "999",
        });
        mockEnqueueEmailIngest.mockResolvedValue(undefined);
    });

    it("enqueues job and returns 200 for valid OIDC + known email", async () => {
        const deps = makeDeps({ integrations: [makeIntegration("int1")] });

        const result = await handleGmailPush(validBody, validAuthHeader, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).toHaveBeenCalledWith("int1", "999");
    });

    it("returns 200 without enqueueing when OIDC verification fails", async () => {
        mockVerifyIdToken.mockRejectedValue(new Error("invalid token"));

        const deps = makeDeps();
        const result = await handleGmailPush(validBody, validAuthHeader, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("rejects (no enqueue, no OIDC call) when the audience is not configured", async () => {
        const deps = makeDeps({ pubsubAudience: "" });
        const result = await handleGmailPush(validBody, validAuthHeader, deps);

        expect(result.status).toBe(200);
        expect(mockVerifyIdToken).not.toHaveBeenCalled();
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("rejects (no enqueue) when the push service account is not configured", async () => {
        const deps = makeDeps({ pubsubServiceAccount: "" });
        const result = await handleGmailPush(validBody, validAuthHeader, deps);

        expect(result.status).toBe(200);
        expect(mockVerifyIdToken).not.toHaveBeenCalled();
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("verifies the token against the configured audience", async () => {
        await handleGmailPush(validBody, validAuthHeader, makeDeps());

        expect(mockVerifyIdToken).toHaveBeenCalledWith(
            expect.objectContaining({ audience: "https://example.com/api/webhooks/gmail/push" })
        );
    });

    it("rejects a valid Google token issued to a different service account", async () => {
        mockVerifyIdToken.mockResolvedValue(makeTicket({ email: "attacker@evil.iam.gserviceaccount.com" }));

        const result = await handleGmailPush(validBody, validAuthHeader, makeDeps());

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("rejects a token whose email is not verified", async () => {
        mockVerifyIdToken.mockResolvedValue(makeTicket({ email_verified: false }));

        const result = await handleGmailPush(validBody, validAuthHeader, makeDeps());

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("rejects a token without an email claim", async () => {
        mockVerifyIdToken.mockResolvedValue({ getPayload: () => ({ email_verified: true }) });

        const result = await handleGmailPush(validBody, validAuthHeader, makeDeps());

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("returns 200 without enqueueing when Authorization header is missing", async () => {
        const deps = makeDeps();
        const result = await handleGmailPush(validBody, null, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("returns 200 without enqueueing when Authorization header is not Bearer", async () => {
        const deps = makeDeps();
        const result = await handleGmailPush(validBody, "Basic somecredentials", deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("returns 200 without enqueueing when email has no connected integration", async () => {
        const deps = makeDeps({ integrations: [] });

        const result = await handleGmailPush(validBody, validAuthHeader, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("returns 200 without enqueueing when pubsub payload cannot be decoded", async () => {
        mockDecodePubSubPayload.mockImplementation(() => {
            throw new Error("invalid base64");
        });

        const deps = makeDeps();
        const result = await handleGmailPush("{}", validAuthHeader, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("returns 200 even when enqueueEmailIngest throws (no Pub/Sub retry)", async () => {
        mockEnqueueEmailIngest.mockRejectedValue(new Error("Queue unavailable"));

        const deps = makeDeps({ integrations: [makeIntegration()] });
        const result = await handleGmailPush(validBody, validAuthHeader, deps);

        expect(result.status).toBe(200);
    });

    it("returns 200 even when getDataFromDb throws", async () => {
        const deps = makeDeps({ getDataFromDbError: new Error("DB error") });

        const result = await handleGmailPush(validBody, validAuthHeader, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
    });

    it("uses jobId deduplication pattern (integrationId in job call)", async () => {
        const deps = makeDeps({ integrations: [makeIntegration("dedup_int")] });

        await handleGmailPush(validBody, validAuthHeader, deps);

        // enqueueEmailIngest is called with integrationId — that function handles jobId internally
        expect(mockEnqueueEmailIngest).toHaveBeenCalledWith("dedup_int", expect.any(String));
    });

    it("passes historyId from pubsub payload to enqueue", async () => {
        mockDecodePubSubPayload.mockReturnValue({
            emailAddress: "connected@gmail.com",
            historyId: "specific_history_123",
        });
        const deps = makeDeps({ integrations: [makeIntegration("int1")] });

        await handleGmailPush(validBody, validAuthHeader, deps);

        expect(mockEnqueueEmailIngest).toHaveBeenCalledWith("int1", "specific_history_123");
    });
});
