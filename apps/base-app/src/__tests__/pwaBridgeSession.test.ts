/**
 * pwaBridgeSession state machine (DB injected as mocks).
 *
 * Regression coverage for the PWA bridge account takeover: secrets stored
 * only as hashes, every transition atomic on the expected status/provider/
 * expiry (a revoked / expired / accepted doc never transitions again), the
 * pairing-code attempt cap, one-shot consumption and Gmail token parking.
 */
import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";

vi.mock("@moix197/db/server", () => ({
    addItemToDb: vi.fn(),
    getDataFromDb: vi.fn(),
    findOneAndUpdateInDb: vi.fn(),
    incrementItemFieldInDb: vi.fn(),
}));

import {
    acceptBridgeSession,
    captureGmailBridgeTokens,
    consumeBridgeSession,
    createBridgeSession,
    getBridgeSessionForPollSecret,
    isPendingBridgeSession,
    MAX_PAIRING_CODE_ATTEMPTS,
    revokeBridgeSession,
    verifyPairingCode,
    type BridgeDb,
} from "../lib/pwaBridgeSession";
import type { PwaLoginSessionDoc } from "../data/models/PwaLoginSession.model";

const TENANT_ID = "64b000000000000000000001";
const USER_TENANT_ID = "64b000000000000000000002";
const USER_ID = "64b000000000000000000003";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const POLL_SECRET = "a".repeat(64);
const PAIRING_CODE = "ABCD2345";
const NOW = 1_700_000_000_000;
const MODELS = {};

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function makeDoc(overrides: Partial<PwaLoginSessionDoc> = {}): PwaLoginSessionDoc {
    return {
        _id: { toString: () => "64b0000000000000000000aa" } as PwaLoginSessionDoc["_id"],
        loginSessionId: LOGIN_SESSION_ID,
        provider: "google",
        status: "pending",
        pollSecretHash: sha256(POLL_SECRET),
        pairingCodeHash: sha256(PAIRING_CODE),
        codeAttempts: 0,
        expiresAt: new Date(NOW + 300_000),
        createdAt: new Date(NOW),
        updatedAt: new Date(NOW),
        ...overrides,
    };
}

function makeDb(overrides: Partial<Record<keyof BridgeDb, ReturnType<typeof vi.fn>>> = {}) {
    const fns = {
        addItemToDb: vi.fn().mockResolvedValue({}),
        getDataFromDb: vi.fn().mockResolvedValue([]),
        findOneAndUpdateInDb: vi.fn().mockResolvedValue(null),
        incrementItemFieldInDb: vi.fn().mockResolvedValue(null),
        ...overrides,
    };
    return { fns, db: fns as unknown as BridgeDb };
}

describe("createBridgeSession", () => {
    it("returns the poll secret and pairing code but stores only their SHA-256", async () => {
        const { fns, db } = makeDb();
        const created = await createBridgeSession("google", MODELS, undefined, db, NOW);

        expect(created.pollSecret).toMatch(/^[a-f0-9]{64}$/);
        expect(created.pairingCode).toMatch(/^[2-9A-HJ-NP-Z]{8}$/);
        const stored = fns.addItemToDb.mock.calls[0]![0].data;
        expect(stored).toEqual(expect.objectContaining({
            loginSessionId: created.loginSessionId,
            provider: "google",
            status: "pending",
            pollSecretHash: sha256(created.pollSecret),
            pairingCodeHash: sha256(created.pairingCode),
            expiresAt: new Date(NOW + 300_000),
        }));
        expect(JSON.stringify(stored)).not.toContain(created.pollSecret);
        expect(JSON.stringify(stored)).not.toContain(created.pairingCode);
    });

    it("records the owner of a gmail bridge and refuses one without owner", async () => {
        const { fns, db } = makeDb();
        await createBridgeSession("gmail", MODELS, { userId: USER_ID, tenantId: TENANT_ID, userTenantId: USER_TENANT_ID }, db, NOW);
        expect(fns.addItemToDb.mock.calls[0]![0].data).toEqual(expect.objectContaining({
            gmailUserId: USER_ID, gmailTenantId: TENANT_ID, gmailUserTenantId: USER_TENANT_ID,
        }));

        await expect(createBridgeSession("gmail", MODELS, undefined, db, NOW)).rejects.toThrow(/owner/);
        expect(fns.addItemToDb).toHaveBeenCalledTimes(1);
    });
});

describe("getBridgeSessionForPollSecret", () => {
    it("returns the doc only for the poll-secret holder", async () => {
        const { db } = makeDb({ getDataFromDb: vi.fn().mockResolvedValue([makeDoc()]) });
        expect(await getBridgeSessionForPollSecret(LOGIN_SESSION_ID, POLL_SECRET, MODELS, db)).not.toBeNull();
        expect(await getBridgeSessionForPollSecret(LOGIN_SESSION_ID, "b".repeat(64), MODELS, db)).toBeNull();
    });
});

describe("verifyPairingCode", () => {
    it("accepts the right code without counting an attempt", async () => {
        const { fns, db } = makeDb();
        expect(await verifyPairingCode(makeDoc(), PAIRING_CODE, MODELS, db)).toBe(true);
        expect(fns.incrementItemFieldInDb).not.toHaveBeenCalled();
    });

    it("counts a wrong code atomically (capped filter) and does not revoke under the cap", async () => {
        const { fns, db } = makeDb({ incrementItemFieldInDb: vi.fn().mockResolvedValue(makeDoc({ codeAttempts: 1 })) });
        expect(await verifyPairingCode(makeDoc(), "ZZZZ2222", MODELS, db)).toBe(false);
        expect(fns.incrementItemFieldInDb).toHaveBeenCalledWith(expect.objectContaining({
            field: "codeAttempts",
            filter: expect.objectContaining({ status: "pending", codeAttempts: { $lt: MAX_PAIRING_CODE_ATTEMPTS } }),
        }));
        expect(fns.findOneAndUpdateInDb).not.toHaveBeenCalled();
    });

    it("revokes the bridge (and wipes its material) at the attempt cap", async () => {
        const { fns, db } = makeDb({
            incrementItemFieldInDb: vi.fn().mockResolvedValue(makeDoc({ codeAttempts: MAX_PAIRING_CODE_ATTEMPTS })),
        });
        expect(await verifyPairingCode(makeDoc(), "ZZZZ2222", MODELS, db, vi.fn())).toBe(false);
        expect(fns.findOneAndUpdateInDb).toHaveBeenCalledWith(expect.objectContaining({
            filter: expect.objectContaining({ status: "pending" }),
            update: expect.objectContaining({ status: "revoked", pairingCodeHash: "", sessionClaims: null, gmailCredentials: "" }),
        }));
    });
});

describe("revokeBridgeSession", () => {
    it("lockout via wrong codes hands the parked (pre-revoke) Gmail doc to the token revoke", async () => {
        const parked = makeDoc({ provider: "gmail", gmailCredentials: "iv:tag:data", gmailTenantId: TENANT_ID });
        const { db } = makeDb({
            incrementItemFieldInDb: vi.fn().mockResolvedValue(makeDoc({ codeAttempts: MAX_PAIRING_CODE_ATTEMPTS })),
            findOneAndUpdateInDb: vi.fn().mockResolvedValue(parked),
        });
        const discard = vi.fn().mockResolvedValue(undefined);

        await verifyPairingCode(parked, "ZZZZ2222", MODELS, db, discard);

        expect(discard).toHaveBeenCalledTimes(1);
        expect(discard).toHaveBeenCalledWith(parked);
    });

    it("hands nothing over when the bridge was no longer pending (lost race)", async () => {
        const { db } = makeDb({ findOneAndUpdateInDb: vi.fn().mockResolvedValue(null) });
        const discard = vi.fn().mockResolvedValue(undefined);

        await revokeBridgeSession(makeDoc({ provider: "gmail" }), MODELS, db, discard);

        expect(discard).toHaveBeenCalledWith(null);
    });
});

describe("acceptBridgeSession", () => {
    it("transitions only a pending, unexpired doc of the provider with the verified code (one atomic update)", async () => {
        const doc = makeDoc();
        const { fns, db } = makeDb({ findOneAndUpdateInDb: vi.fn().mockResolvedValue(doc) });
        const claims = { userId: USER_ID, authTime: NOW + 1 };

        expect(await acceptBridgeSession(doc, "google", { sessionClaims: claims }, MODELS, db, NOW)).toBe(true);
        expect(fns.findOneAndUpdateInDb).toHaveBeenCalledWith(expect.objectContaining({
            filter: {
                loginSessionId: LOGIN_SESSION_ID,
                provider: "google",
                status: "pending",
                expiresAt: { $gt: new Date(NOW) },
                pairingCodeHash: doc.pairingCodeHash,
                codeAttempts: { $lt: MAX_PAIRING_CODE_ATTEMPTS },
            },
            update: { status: "accepted", pairingCodeHash: "", sessionClaims: claims },
        }));
    });

    it("reports false when the doc was revoked, expired or already accepted meanwhile", async () => {
        const { db } = makeDb({ findOneAndUpdateInDb: vi.fn().mockResolvedValue(null) });
        expect(await acceptBridgeSession(makeDoc(), "google", {}, MODELS, db, NOW)).toBe(false);
    });
});

describe("consumeBridgeSession", () => {
    it("is one atomic accepted → revoked for the poll-secret hash, wiping the stored result", async () => {
        const { fns, db } = makeDb({
            findOneAndUpdateInDb: vi.fn().mockResolvedValueOnce(makeDoc({ status: "accepted" })).mockResolvedValue(null),
        });
        const params = { loginSessionId: LOGIN_SESSION_ID, provider: "google" as const, pollSecret: POLL_SECRET };

        expect(await consumeBridgeSession(params, MODELS, db, NOW)).not.toBeNull();
        // Replay / racing second poll: nothing left to consume
        expect(await consumeBridgeSession(params, MODELS, db, NOW)).toBeNull();
        expect(fns.findOneAndUpdateInDb).toHaveBeenCalledWith(expect.objectContaining({
            filter: expect.objectContaining({
                status: "accepted",
                provider: "google",
                pollSecretHash: sha256(POLL_SECRET),
                expiresAt: { $gt: new Date(NOW) },
            }),
            update: expect.objectContaining({ status: "revoked", sessionClaims: null, gmailCredentials: "" }),
        }));
    });
});

describe("captureGmailBridgeTokens / isPendingBridgeSession", () => {
    it("parks tokens once, only on a pending bridge of the same tenant/userTenant, without accepting it", async () => {
        const { fns, db } = makeDb({ findOneAndUpdateInDb: vi.fn().mockResolvedValue(makeDoc({ provider: "gmail" })) });
        const captured = await captureGmailBridgeTokens({
            loginSessionId: LOGIN_SESSION_ID,
            tenantId: TENANT_ID,
            userTenantId: USER_TENANT_ID,
            email: "victim@gmail.com",
            encryptedCredentials: "iv:tag:data",
            confirmNonce: "nonce-1",
        }, MODELS, db, NOW);

        expect(captured).toBe(true);
        const call = fns.findOneAndUpdateInDb.mock.calls[0]![0];
        expect(call.filter).toEqual(expect.objectContaining({
            provider: "gmail",
            status: "pending",
            gmailTenantId: TENANT_ID,
            gmailUserTenantId: USER_TENANT_ID,
            confirmNonceHash: { $exists: false },
        }));
        expect(call.update).toEqual(expect.objectContaining({ confirmNonceHash: sha256("nonce-1"), gmailCredentials: "iv:tag:data" }));
        expect(call.update.status).toBeUndefined();
    });

    it("a captured, expired or other-provider bridge is not pending for the Gmail state check", async () => {
        const pending = makeDb({ getDataFromDb: vi.fn().mockResolvedValue([makeDoc({ provider: "gmail" })]) });
        const captured = makeDb({ getDataFromDb: vi.fn().mockResolvedValue([makeDoc({ provider: "gmail", confirmNonceHash: "x" })]) });
        const expired = makeDb({ getDataFromDb: vi.fn().mockResolvedValue([makeDoc({ provider: "gmail", expiresAt: new Date(NOW - 1) })]) });
        const google = makeDb({ getDataFromDb: vi.fn().mockResolvedValue([makeDoc()]) });

        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, pending.db, NOW)).toBe(true);
        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, captured.db, NOW)).toBe(false);
        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, expired.db, NOW)).toBe(false);
        expect(await isPendingBridgeSession(LOGIN_SESSION_ID, "gmail", MODELS, google.db, NOW)).toBe(false);
    });
});
