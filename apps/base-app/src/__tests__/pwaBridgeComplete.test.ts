/**
 * Unit tests for completeBridgeSession idempotency and correctness.
 *
 * Verifies that:
 *   - A valid loginSessionId transitions from pending to accepted with sessionToken
 *   - Calling completeBridgeSession a second time is idempotent (no double-write)
 *   - A non-existent loginSessionId returns null without errors
 *
 * DB functions are injected as mocks — no live MongoDB required.
 */
import { describe, it, expect, vi } from "vitest";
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

// ─── Imports (after mocks are registered) ────────────────────────────────────
import type { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { completeBridgeSession } from "../lib/pwaBridgeSession";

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

// ─── Status constants ────────────────────────────────────────────────────────
const STATUS_PENDING: RequestStatus = RequestStatusValues[0];   // "pending"
const STATUS_ACCEPTED: RequestStatus = RequestStatusValues[1];  // "accepted"

// ─── Helpers ─────────────────────────────────────────────────────────────────
const TENANT_ID = "tenant-abc-123";
const SESSION_TOKEN = "raw-jwt-cookie-value-xyz";

function makeDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: "doc-id-001",
        loginSessionId: "uuid-test-001",
        provider: "google",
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

// ─── completeBridgeSession — idempotency and correctness ────────────────────
describe("completeBridgeSession (Phase 2)", () => {
    it("sets status to 'accepted' and stores sessionToken for a valid pending session", async () => {
        const pendingDoc = makeDoc({ status: STATUS_PENDING });
        const acceptedDoc = makeDoc({
            status: STATUS_ACCEPTED,
            sessionToken: SESSION_TOKEN,
        });

        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([pendingDoc]),
            updateItemFromDb: vi.fn().mockResolvedValue(acceptedDoc),
        });

        const result = await completeBridgeSession(
            "uuid-test-001",
            SESSION_TOKEN,
            MODELS,
            db,
        );

        expect(db.updateItemFromDb).toHaveBeenCalledOnce();
        expect(db.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                id: pendingDoc._id,
                category: "pwaLoginSessions",
                data: expect.objectContaining({
                    status: STATUS_ACCEPTED,
                    sessionToken: SESSION_TOKEN,
                }),
            }),
        );
        expect(result).toEqual(acceptedDoc);
    });

    it("is idempotent — second call on an already-accepted doc does not write again", async () => {
        const acceptedDoc = makeDoc({
            status: STATUS_ACCEPTED,
            sessionToken: SESSION_TOKEN,
        });

        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([acceptedDoc]),
            updateItemFromDb: vi.fn(),
        });

        const result = await completeBridgeSession(
            "uuid-test-001",
            SESSION_TOKEN,
            MODELS,
            db,
        );

        // Should NOT call updateItemFromDb on an already-accepted doc
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(result).toEqual(acceptedDoc);
    });

    it("returns null for a non-existent loginSessionId (no error, no write)", async () => {
        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([]),
            updateItemFromDb: vi.fn(),
        });

        const result = await completeBridgeSession(
            "nonexistent-uuid",
            SESSION_TOKEN,
            MODELS,
            db,
        );

        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(result).toBeNull();
    });

    it("stores the exact raw cookie value as sessionToken (no transformation)", async () => {
        const rawCookie = "eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2Q0JDLUhTNTEyIn0..complex.jwt.value";
        const pendingDoc = makeDoc({ status: STATUS_PENDING });
        const acceptedDoc = makeDoc({
            status: STATUS_ACCEPTED,
            sessionToken: rawCookie,
        });

        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([pendingDoc]),
            updateItemFromDb: vi.fn().mockResolvedValue(acceptedDoc),
        });

        await completeBridgeSession("uuid-test-001", rawCookie, MODELS, db);

        const updateArg = (db.updateItemFromDb as ReturnType<typeof vi.fn>).mock.calls[0][0];
        expect(updateArg.data.sessionToken).toBe(rawCookie);
    });
});
