/**
 * Unit tests for pwaBridgeSession.ts pure functions.
 *
 * DB functions are injected as mocks — no live MongoDB required.
 * All fixtures include tenantId where applicable per CLAUDE.md testing rules.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Module-level mocks ───────────────────────────────────────────────────────
// Short-circuit the deep import chain pulled in by @moix197/db/server.
vi.mock("@moix197/db/server", () => ({
    addItemToDb: vi.fn(),
    getDataFromDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    connectToDatabase: vi.fn(),
}));

// ─── Imports (after mocks are registered) ────────────────────────────────────
import {
    createBridgeSession,
    getBridgeSession,
    completeBridgeSession,
} from "../lib/pwaBridgeSession";

// ─── Helpers ─────────────────────────────────────────────────────────────────
const TENANT_ID = "tenant-abc-123";

function makeDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: "doc-id-001",
        loginSessionId: "uuid-test-001",
        provider: "google",
        status: "pending",
        tenantId: TENANT_ID,
        expiresAt: new Date(Date.now() + 300_000),
        createdAt: new Date(),
        ...overrides,
    };
}

function makeMockDb(overrides: Partial<{
    addItemToDb: ReturnType<typeof vi.fn>;
    getDataFromDb: ReturnType<typeof vi.fn>;
    updateItemFromDb: ReturnType<typeof vi.fn>;
}> = {}) {
    return {
        addItemToDb: overrides.addItemToDb ?? vi.fn(),
        getDataFromDb: overrides.getDataFromDb ?? vi.fn(),
        updateItemFromDb: overrides.updateItemFromDb ?? vi.fn(),
    };
}

const MODELS = {}; // empty registry — functions don't touch model internals in tests

// ─── createBridgeSession ─────────────────────────────────────────────────────
describe("createBridgeSession", () => {
    it("inserts a doc with correct fields and returns the saved doc", async () => {
        const expectedDoc = makeDoc();
        const db = makeMockDb({
            addItemToDb: vi.fn().mockResolvedValue(expectedDoc),
        });

        const result = await createBridgeSession("uuid-test-001", "google", MODELS, db);

        expect(db.addItemToDb).toHaveBeenCalledOnce();
        const callArg = (db.addItemToDb as ReturnType<typeof vi.fn>).mock.calls[0][0];
        expect(callArg.category).toBe("pwaLoginSessions");
        expect(callArg.data.loginSessionId).toBe("uuid-test-001");
        expect(callArg.data.provider).toBe("google");
        expect(callArg.data.status).toBe("pending");
        expect(callArg.data.expiresAt).toBeInstanceOf(Date);
        expect(result).toEqual(expectedDoc);
    });

    it("accepts 'gmail' as a valid provider", async () => {
        const db = makeMockDb({
            addItemToDb: vi.fn().mockResolvedValue(makeDoc({ provider: "gmail" })),
        });

        await expect(
            createBridgeSession("uuid-gmail-001", "gmail", MODELS, db),
        ).resolves.not.toThrow();
        expect(db.addItemToDb).toHaveBeenCalledOnce();
    });

    it("throws UserFacingError for an invalid provider value", async () => {
        const db = makeMockDb();

        await expect(
            createBridgeSession("uuid-001", "facebook", MODELS, db),
        ).rejects.toMatchObject({
            name: "UserFacingError",
            statusCode: 400,
        });

        // DB must NOT be called when validation fails
        expect(db.addItemToDb).not.toHaveBeenCalled();
    });

    it("throws UserFacingError for empty provider string", async () => {
        const db = makeMockDb();

        await expect(
            createBridgeSession("uuid-001", "", MODELS, db),
        ).rejects.toMatchObject({ name: "UserFacingError" });

        expect(db.addItemToDb).not.toHaveBeenCalled();
    });
});

// ─── getBridgeSession ────────────────────────────────────────────────────────
describe("getBridgeSession", () => {
    it("returns the first matching doc when found", async () => {
        const doc = makeDoc();
        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([doc]),
        });

        const result = await getBridgeSession("uuid-test-001", MODELS, db);
        expect(result).toEqual(doc);
    });

    it("returns null for an unknown loginSessionId", async () => {
        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([]),
        });

        const result = await getBridgeSession("nonexistent-uuid", MODELS, db);
        expect(result).toBeNull();
    });

    it("returns null when DB returns null", async () => {
        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue(null),
        });

        const result = await getBridgeSession("nonexistent-uuid", MODELS, db);
        expect(result).toBeNull();
    });
});

// ─── completeBridgeSession ───────────────────────────────────────────────────
describe("completeBridgeSession", () => {
    it("updates status to 'accepted' and stores sessionToken", async () => {
        const pendingDoc = makeDoc({ status: "pending" });
        const acceptedDoc = makeDoc({ status: "accepted", sessionToken: "tok-xyz" });

        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([pendingDoc]),
            updateItemFromDb: vi.fn().mockResolvedValue(acceptedDoc),
        });

        const result = await completeBridgeSession(
            "uuid-test-001",
            "tok-xyz",
            MODELS,
            db,
        );

        expect(db.updateItemFromDb).toHaveBeenCalledOnce();
        const updateCall = (db.updateItemFromDb as ReturnType<typeof vi.fn>).mock.calls[0][0];
        expect(updateCall.data.status).toBe("accepted");
        expect(updateCall.data.sessionToken).toBe("tok-xyz");
        expect(result).toEqual(acceptedDoc);
    });

    it("is idempotent — second call on an already-accepted doc does not call updateItemFromDb again", async () => {
        const acceptedDoc = makeDoc({ status: "accepted", sessionToken: "tok-xyz" });

        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([acceptedDoc]),
            updateItemFromDb: vi.fn(),
        });

        const result = await completeBridgeSession(
            "uuid-test-001",
            "tok-xyz",
            MODELS,
            db,
        );

        // Should return the existing doc without calling update
        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(result).toEqual(acceptedDoc);
    });

    it("returns null when the session doc does not exist (no update, no error)", async () => {
        const db = makeMockDb({
            getDataFromDb: vi.fn().mockResolvedValue([]),
            updateItemFromDb: vi.fn(),
        });

        const result = await completeBridgeSession(
            "nonexistent-uuid",
            "tok-xyz",
            MODELS,
            db,
        );

        expect(db.updateItemFromDb).not.toHaveBeenCalled();
        expect(result).toBeNull();
    });
});
