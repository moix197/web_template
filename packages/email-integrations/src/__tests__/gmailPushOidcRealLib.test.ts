import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { OAuth2Client } from "google-auth-library";

type FederatedSignonCertsResponse = Awaited<ReturnType<OAuth2Client["getFederatedSignonCertsAsync"]>>;

// Exercises the push handler against the REAL google-auth-library (no module
// mock): only the Google cert download is stubbed, so audience, issuer, expiry
// and signature checks run in the library's own verifyIdToken. No network.

const mockEnqueueEmailIngest = vi.hoisted(() => vi.fn());

vi.mock("@moix197/email-integrations/server", () => ({
    decodePubSubPayload: (data: string) => JSON.parse(Buffer.from(data, "base64").toString("utf8")),
    enqueueEmailIngest: mockEnqueueEmailIngest,
}));

import { handleGmailPush } from "../../../../apps/base-app/src/app/api/webhooks/gmail/push/handler";

const AUDIENCE = "https://example.com/api/webhooks/gmail/push";
const SERVICE_ACCOUNT = "gmail-push@my-project.iam.gserviceaccount.com";
const TENANT_ID = "64b0000000000000000000a1";
const KID = "test-kid";

const googleKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKey = generateKeyPairSync("rsa", { modulusLength: 2048 });

function base64url(value: object): string {
    return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signIdToken(claims: Record<string, unknown> = {}, privateKey: KeyObject = googleKey.privateKey): string {
    const now = Math.floor(Date.now() / 1000);
    const header = base64url({ alg: "RS256", typ: "JWT", kid: KID });
    const payload = base64url({
        iss: "https://accounts.google.com",
        aud: AUDIENCE,
        email: SERVICE_ACCOUNT,
        email_verified: true,
        sub: "1234567890",
        iat: now,
        exp: now + 600,
        ...claims,
    });
    const signature = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), privateKey).toString("base64url");
    return `${header}.${payload}.${signature}`;
}

function makeBody(): string {
    const data = Buffer.from(JSON.stringify({ emailAddress: "connected@gmail.com", historyId: "999" })).toString("base64");
    return JSON.stringify({ message: { data } });
}

function makeDeps() {
    return {
        getDataFromDb: vi.fn().mockResolvedValue([
            { _id: { toString: () => "int1" }, tenantId: { toString: () => TENANT_ID } },
        ]),
        models: {},
        pubsubAudience: AUDIENCE,
        pubsubServiceAccount: SERVICE_ACCOUNT,
    };
}

describe("handleGmailPush with the real google-auth-library", () => {
    beforeEach(() => {
        mockEnqueueEmailIngest.mockReset().mockResolvedValue(undefined);
        const certs: FederatedSignonCertsResponse = {
            certs: { [KID]: googleKey.publicKey.export({ type: "spki", format: "pem" }).toString() },
            format: "PEM" as FederatedSignonCertsResponse["format"],
        };
        vi.spyOn(OAuth2Client.prototype, "getFederatedSignonCertsAsync").mockResolvedValue(certs);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("accepts a valid Google-signed token and enqueues the integration once", async () => {
        const result = await handleGmailPush(makeBody(), `Bearer ${signIdToken()}`, makeDeps());

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).toHaveBeenCalledTimes(1);
        expect(mockEnqueueEmailIngest).toHaveBeenCalledWith("int1", "999", TENANT_ID);
    });

    it("rejects a missing bearer token", async () => {
        const deps = makeDeps();

        const result = await handleGmailPush(makeBody(), null, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });

    it.each([
        ["a wrong audience", signIdToken({ aud: "https://attacker.example.com/push" })],
        ["a non-Google issuer", signIdToken({ iss: "https://evil.example.com" })],
        ["an expired token", signIdToken({ iat: 1_000_000, exp: 1_000_600 })],
        ["a token signed by another key", signIdToken({}, otherKey.privateKey)],
        ["another service account", signIdToken({ email: "other@my-project.iam.gserviceaccount.com" })],
        ["an unverified email", signIdToken({ email_verified: false })],
        ["a malformed token", "not.a.jwt"],
    ])("rejects %s without enqueueing", async (_label, token) => {
        const deps = makeDeps();

        const result = await handleGmailPush(makeBody(), `Bearer ${token}`, deps);

        expect(result.status).toBe(200);
        expect(mockEnqueueEmailIngest).not.toHaveBeenCalled();
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });
});
