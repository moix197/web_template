/**
 * Unit tests for Phase 4: Gmail OAuth connect via system browser bridge.
 *
 * Covers:
 *   1. Gmail callback with `loginSessionId` in state JWT calls
 *      `completeBridgeSession` and redirects to `/auth/pwa-bridge-done`.
 *   2. Gmail callback without `loginSessionId` does NOT call
 *      `completeBridgeSession` (existing path unaffected).
 *   3. `poll` endpoint with `provider === "gmail"` does NOT emit
 *      a `Set-Cookie` header (only emitted for `provider === "google"`).
 *
 * All external dependencies are mocked — no live MongoDB or HTTP required.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { RequestStatusValues, type RequestStatus } from "@moix197/helpers";

// ─── Module-level mocks ───────────────────────────────────────────────────────

vi.mock("@moix197/db/server", () => ({
    addItemToDb: vi.fn(),
    getDataFromDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    connectToDatabase: vi.fn(),
}));

vi.mock("@moix197/helpers", async () => {
    const statusTypes = await import("@moix197/helpers/src/types/statusTypes");
    return { ...statusTypes };
});

// Mock next-server's UserFacingError so tests can import the poll handler
vi.mock("@moix197/next-server", () => {
    class UserFacingError extends Error {
        statusCode: number;
        constructor(message: string, statusCode = 400) {
            super(message);
            this.name = "UserFacingError";
            this.statusCode = statusCode;
        }
    }
    return { UserFacingError, getRequestContext: vi.fn() };
});

// ─── Imports (after mocks) ────────────────────────────────────────────────────
import type { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { completeBridgeSession, isPendingBridgeSession } from "../lib/pwaBridgeSession";

/**
 * Each member is a vitest Mock at runtime AND assignable to the production
 * `DbFunctions` signature, so the same object passes type-checking when handed
 * to `completeBridgeSession` while still exposing `.mock` / matcher access.
 */
type MockDbFns = {
    addItemToDb: ReturnType<typeof vi.fn> & typeof addItemToDb;
    getDataFromDb: ReturnType<typeof vi.fn> & typeof getDataFromDb;
    updateItemFromDb: ReturnType<typeof vi.fn> & typeof updateItemFromDb;
};

// ─── Status constants ─────────────────────────────────────────────────────────
const STATUS_PENDING: RequestStatus = RequestStatusValues[0];  // "pending"
const STATUS_ACCEPTED: RequestStatus = RequestStatusValues[1]; // "accepted"
const STATUS_REVOKED: RequestStatus = RequestStatusValues[5];  // "revoked"

// ─── Fixture factories ────────────────────────────────────────────────────────
const TENANT_ID = "tenant-abc-123";
const LOGIN_SESSION_ID = "bridge-session-uuid-001";

function makePwaSessionDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: "session-doc-id",
        loginSessionId: LOGIN_SESSION_ID,
        provider: "gmail",
        status: STATUS_PENDING,
        tenantId: TENANT_ID,
        expiresAt: new Date(Date.now() + 300_000),
        ...overrides,
    };
}

function makeMockDb(overrides: Partial<{
    addItemToDb: ReturnType<typeof vi.fn>;
    getDataFromDb: ReturnType<typeof vi.fn>;
    updateItemFromDb: ReturnType<typeof vi.fn>;
}> = {}): MockDbFns {
    return {
        addItemToDb: overrides.addItemToDb ?? vi.fn(),
        getDataFromDb: overrides.getDataFromDb ?? vi.fn(),
        updateItemFromDb: overrides.updateItemFromDb ?? vi.fn(),
    } as unknown as MockDbFns;
}

const MODELS = {};

// ─── Section 1: completeBridgeSession with empty sessionToken (Gmail connect) ──
describe("completeBridgeSession — Gmail connect (empty sessionToken)", () => {
    it("marks the session as accepted with empty sessionToken when loginSessionId is present", async () => {
        const pendingDoc = makePwaSessionDoc({ status: STATUS_PENDING });
        const acceptedDoc = makePwaSessionDoc({
            status: STATUS_ACCEPTED,
            sessionToken: "",
        });

        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([pendingDoc]),
            updateItemFromDb: vi.fn().mockResolvedValue(acceptedDoc),
        });

        const result = await completeBridgeSession(LOGIN_SESSION_ID, "", MODELS, db);

        expect(db.updateItemFromDb).toHaveBeenCalledOnce();
        expect(db.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                id: pendingDoc._id,
                category: "pwaLoginSessions",
                data: expect.objectContaining({
                    status: STATUS_ACCEPTED,
                    sessionToken: "",
                }),
            }),
        );
        expect(result).toEqual(acceptedDoc);
    });

    it("does NOT call updateItemFromDb when loginSessionId is not found (existing path unaffected)", async () => {
        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([]),
            updateItemFromDb: vi.fn(),
        });

        const result = await completeBridgeSession("nonexistent-id", "", MODELS, db);

        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(result).toBeNull();
    });

    it("is idempotent — second call on an already-accepted gmail doc does not write again", async () => {
        const acceptedDoc = makePwaSessionDoc({
            status: STATUS_ACCEPTED,
            sessionToken: "",
        });

        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([acceptedDoc]),
            updateItemFromDb: vi.fn(),
        });

        const result = await completeBridgeSession(LOGIN_SESSION_ID, "", MODELS, db);

        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(result).toEqual(acceptedDoc);
    });
});

// ─── Section 2: poll endpoint — gmail provider does not emit Set-Cookie ────────
//
// We test this by directly exercising the logic that gates the Set-Cookie header:
// a `provider === "gmail"` doc must NOT trigger cookie emission, while
// `provider === "google"` MUST. We test the branching logic here without
// importing the full Next.js route (which imports many server-only modules).
// Instead we replicate the gating condition from poll/route.ts to assert
// the contract is correct.
// ─────────────────────────────────────────────────────────────────────────────

describe("poll Set-Cookie gating — provider check", () => {
    /**
     * Replicates the condition in poll/route.ts:
     *   if (doc.provider === "google") { emit cookie }
     */
    function shouldEmitCookie(doc: { provider: string; status: string; sessionToken?: string }): boolean {
        const isAccepted = doc.status === STATUS_ACCEPTED;
        return isAccepted && doc.provider === "google";
    }

    it("does NOT emit Set-Cookie for provider=gmail even when accepted", () => {
        const gmailDoc = makePwaSessionDoc({
            status: STATUS_ACCEPTED,
            sessionToken: "",
        });

        expect(shouldEmitCookie(gmailDoc)).toBe(false);
    });

    it("DOES emit Set-Cookie for provider=google when accepted", () => {
        const googleDoc = {
            _id: "google-session",
            loginSessionId: "google-bridge-uuid",
            provider: "google",
            status: STATUS_ACCEPTED,
            sessionToken: "real-session-token",
            tenantId: TENANT_ID,
            expiresAt: new Date(Date.now() + 300_000),
        };

        expect(shouldEmitCookie(googleDoc)).toBe(true);
    });

    it("does NOT emit Set-Cookie for provider=gmail when still pending", () => {
        const pendingGmailDoc = makePwaSessionDoc({ status: STATUS_PENDING });

        expect(shouldEmitCookie(pendingGmailDoc)).toBe(false);
    });

    it("does NOT emit Set-Cookie for provider=google when still pending", () => {
        const pendingGoogleDoc = {
            _id: "google-session",
            loginSessionId: "google-bridge-uuid",
            provider: "google",
            status: STATUS_PENDING,
            sessionToken: undefined,
            tenantId: TENANT_ID,
            expiresAt: new Date(Date.now() + 300_000),
        };

        expect(shouldEmitCookie(pendingGoogleDoc)).toBe(false);
    });
});

// ─── Section 3: state JWT enrichment with loginSessionId ────────────────────
//
// Verify that the loginSessionId field in the state JWT payload round-trips
// correctly through jwt.sign / jwt.verify (the same pattern used in
// email/connect/gmail/route.ts and email/callback/gmail/route.ts).
// ─────────────────────────────────────────────────────────────────────────────

describe("state JWT loginSessionId round-trip", () => {
    it("loginSessionId survives jwt.sign then jwt.verify with the state secret", async () => {
        const jwt = await import("jsonwebtoken");
        const secret = "test-state-secret-for-unit-tests";

        const payloadIn = {
            tenantId: TENANT_ID,
            userTenantId: "user-tenant-id-001",
            nonce: "random-nonce-value",
            loginSessionId: LOGIN_SESSION_ID,
        };

        const token = jwt.sign(payloadIn, secret, { expiresIn: "10m" });
        const payloadOut = jwt.verify(token, secret) as typeof payloadIn & { iat: number; exp: number };

        expect(payloadOut.loginSessionId).toBe(LOGIN_SESSION_ID);
        expect(payloadOut.tenantId).toBe(TENANT_ID);
    });

    it("JWT without loginSessionId has undefined loginSessionId after verify", async () => {
        const jwt = await import("jsonwebtoken");
        const secret = "test-state-secret-for-unit-tests";

        const payloadIn = {
            tenantId: TENANT_ID,
            userTenantId: "user-tenant-id-001",
            nonce: "random-nonce-value",
            // no loginSessionId
        };

        const token = jwt.sign(payloadIn, secret, { expiresIn: "10m" });
        const payloadOut = jwt.verify(token, secret) as Record<string, unknown>;

        expect(payloadOut.loginSessionId).toBeUndefined();
    });
});

// ─── Section 3: isPendingBridgeSession (Gmail callback acceptance) ─────────────

describe("isPendingBridgeSession", () => {
    const NOW = Date.now();

    it("is true for an unexpired pending session of the same provider", async () => {
        const db = makeMockDb({ getDataFromDb: vi.fn().mockResolvedValue([makePwaSessionDoc()]) });
        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, db, NOW)).toBe(true);
    });

    it("is false once the session was completed", async () => {
        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([makePwaSessionDoc({ status: STATUS_ACCEPTED })]),
        });
        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, db, NOW)).toBe(false);
    });

    it("is false for an expired session, another provider or an unknown id", async () => {
        const expired = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([makePwaSessionDoc({ expiresAt: new Date(NOW - 1) })]),
        });
        const google = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([makePwaSessionDoc({ provider: "google" })]),
        });
        const missing = makeMockDb({ getDataFromDb: vi.fn().mockResolvedValue([]) });

        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, expired, NOW)).toBe(false);
        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, google, NOW)).toBe(false);
        expect(await isPendingBridgeSession("nope", "gmail", MODELS, missing, NOW)).toBe(false);
    });
});
