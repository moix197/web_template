/**
 * pwaBridgeSession — state machine of the PWA OAuth bridge (pwaLoginSessions).
 *
 * The installed app (PWA) cannot run Google OAuth itself, so it opens the
 * system browser and waits. Binding rules (see the poll / complete routes):
 * - only the client that created the bridge holds `pollSecret` (returned
 *   once, stored hashed) and only it can receive the result;
 * - the browser must confirm with the `pairingCode` the app displays, so a
 *   link sent by someone else can never complete a bridge for them;
 * - every transition is one atomic `findOneAndUpdateInDb` on the expected
 *   status: pending → accepted → revoked (consumed). Nothing moves back.
 *
 * DB functions are injected so this is unit-testable without MongoDB.
 */
import crypto from "node:crypto";
import {
    addItemToDb,
    findOneAndUpdateInDb,
    getDataFromDb,
    incrementItemFieldInDb,
} from "@moix197/db/server";
import type { Models } from "@moix197/db/server";
import { RequestStatusValues, type RequestStatus } from "@moix197/helpers";
import type { PwaLoginSessionDoc } from "@/data/models/PwaLoginSession.model";
import {
    bridgeSecretMatches,
    generatePairingCode,
    generatePollSecret,
    hashBridgeSecret,
} from "@/lib/pwaBridgeSecrets";
import { revokeParkedGmailTokens, type ParkedGmailBridge } from "@/lib/gmailBridgeTokens";

export const BRIDGE_PROVIDERS = ["google", "gmail"] as const;
export type BridgeProvider = (typeof BRIDGE_PROVIDERS)[number];

const CATEGORY = "pwaLoginSessions";
const STATUS_PENDING: RequestStatus = RequestStatusValues[0]; // "pending"
const STATUS_ACCEPTED: RequestStatus = RequestStatusValues[1]; // "accepted"
const STATUS_REVOKED: RequestStatus = RequestStatusValues[5]; // "revoked"

/** TTL for a bridge session: 300 seconds (5 minutes). */
export const BRIDGE_SESSION_TTL_MS = 300_000;
/** Wrong pairing codes allowed per bridge before it is revoked. */
export const MAX_PAIRING_CODE_ATTEMPTS = 5;

export type BridgeDb = {
    addItemToDb: typeof addItemToDb;
    getDataFromDb: typeof getDataFromDb;
    findOneAndUpdateInDb: typeof findOneAndUpdateInDb;
    incrementItemFieldInDb: typeof incrementItemFieldInDb;
};

// Built per call (not at import) so importing this module never touches the db exports
const liveDb = (): BridgeDb => ({ addItemToDb, getDataFromDb, findOneAndUpdateInDb, incrementItemFieldInDb });

/** gmail bridges: the authenticated user that started the connect. */
export interface GmailBridgeOwner {
    userId: string;
    tenantId: string;
    userTenantId: string;
}

export interface CreatedBridgeSession {
    loginSessionId: string;
    /** Returned to the creating client only; never stored in clear. */
    pollSecret: string;
    /** Shown by the creating client; typed by the user in the system browser. */
    pairingCode: string;
    expiresAt: Date;
}

// Material wiped whenever a bridge leaves the pending/accepted states
const WIPED_MATERIAL = { pairingCodeHash: "", sessionClaims: null, gmailCredentials: "", confirmNonceHash: "" };

export async function createBridgeSession(
    provider: BridgeProvider,
    models: Models,
    gmailOwner?: GmailBridgeOwner,
    db: Pick<BridgeDb, "addItemToDb"> = liveDb(),
    now: number = Date.now(),
): Promise<CreatedBridgeSession> {
    if (provider === "gmail" && !gmailOwner) throw new Error("gmail bridge requires its owner");
    const loginSessionId = crypto.randomUUID();
    const pollSecret = generatePollSecret();
    const pairingCode = generatePairingCode();
    const expiresAt = new Date(now + BRIDGE_SESSION_TTL_MS);
    const owner = provider === "gmail" && gmailOwner
        ? {
              gmailUserId: gmailOwner.userId,
              gmailTenantId: gmailOwner.tenantId,
              gmailUserTenantId: gmailOwner.userTenantId,
          }
        : {};

    await db.addItemToDb<PwaLoginSessionDoc>({
        category: CATEGORY,
        data: {
            loginSessionId,
            provider,
            status: STATUS_PENDING,
            pollSecretHash: hashBridgeSecret(pollSecret),
            pairingCodeHash: hashBridgeSecret(pairingCode),
            codeAttempts: 0,
            expiresAt,
            ...owner,
        },
        models,
    });

    return { loginSessionId, pollSecret, pairingCode, expiresAt };
}

/** The bridge doc for `loginSessionId`, or null. */
export async function getBridgeSession(
    loginSessionId: string,
    models: Models,
    db: Pick<BridgeDb, "getDataFromDb"> = liveDb(),
): Promise<PwaLoginSessionDoc | null> {
    const results = await db.getDataFromDb<PwaLoginSessionDoc>({
        category: CATEGORY,
        data: { loginSessionId },
        models,
    });
    if (!results) return null;
    if (Array.isArray(results)) return results[0] ?? null;
    return results;
}

/** The bridge doc only for the holder of its poll secret (constant-time), else null. */
export async function getBridgeSessionForPollSecret(
    loginSessionId: string,
    pollSecret: string,
    models: Models,
    db: Pick<BridgeDb, "getDataFromDb"> = liveDb(),
): Promise<PwaLoginSessionDoc | null> {
    const doc = await getBridgeSession(loginSessionId, models, db);
    if (!doc || !bridgeSecretMatches(pollSecret, doc.pollSecretHash)) return null;
    return doc;
}

function isUnexpired(doc: Pick<PwaLoginSessionDoc, "expiresAt">, now: number): boolean {
    const expiresAt = new Date(doc.expiresAt).getTime();
    return Number.isFinite(expiresAt) && expiresAt > now;
}

/** Pending, unexpired, of `provider`. */
export function isLivePendingBridge(
    doc: PwaLoginSessionDoc | null,
    provider: BridgeProvider,
    now: number = Date.now(),
): doc is PwaLoginSessionDoc {
    return !!doc && doc.provider === provider && doc.status === STATUS_PENDING && isUnexpired(doc, now);
}

export function isAcceptedBridge(doc: PwaLoginSessionDoc, now: number = Date.now()): boolean {
    return doc.status === STATUS_ACCEPTED && isUnexpired(doc, now);
}

/** Best-effort cleanup of the result parked on a revoked bridge (never throws). */
export type DiscardParkedTokens = (bridge: ParkedGmailBridge | null) => Promise<void>;

/**
 * Revokes a pending bridge for good (wiping its stored material) and, for a
 * Gmail bridge whose tokens were parked but never claimed, revokes the grant
 * at Google (best effort). TTL expiry deletes docs without running this.
 */
export async function revokeBridgeSession(
    doc: PwaLoginSessionDoc,
    models: Models,
    db: Pick<BridgeDb, "findOneAndUpdateInDb"> = liveDb(),
    discardParkedTokens: DiscardParkedTokens = revokeParkedGmailTokens,
): Promise<void> {
    const previous = await db.findOneAndUpdateInDb<PwaLoginSessionDoc>({
        category: CATEGORY,
        filter: { _id: doc._id.toString(), status: STATUS_PENDING },
        update: { status: STATUS_REVOKED, ...WIPED_MATERIAL },
        models,
    });
    await discardParkedTokens(previous);
}

/**
 * True when `code` matches the bridge's pairing code. A wrong code counts
 * one attempt (atomic, capped); at the cap the bridge is revoked for good
 * (parked Gmail tokens are revoked at Google, best effort).
 */
export async function verifyPairingCode(
    doc: PwaLoginSessionDoc,
    code: string,
    models: Models,
    db: Pick<BridgeDb, "findOneAndUpdateInDb" | "incrementItemFieldInDb"> = liveDb(),
    discardParkedTokens: DiscardParkedTokens = revokeParkedGmailTokens,
): Promise<boolean> {
    if (bridgeSecretMatches(code, doc.pairingCodeHash)) return true;

    const counted = await db.incrementItemFieldInDb<PwaLoginSessionDoc>({
        category: CATEGORY,
        filter: { _id: doc._id.toString(), status: STATUS_PENDING, codeAttempts: { $lt: MAX_PAIRING_CODE_ATTEMPTS } },
        field: "codeAttempts",
        models,
    });
    if (!counted || counted.codeAttempts >= MAX_PAIRING_CODE_ATTEMPTS) {
        await revokeBridgeSession(doc, models, db, discardParkedTokens);
    }
    return false;
}

/**
 * Atomic pending → accepted for the doc whose pairing code was verified.
 * False when it is no longer pending / unexpired / under the attempt cap.
 */
export async function acceptBridgeSession(
    doc: PwaLoginSessionDoc,
    provider: BridgeProvider,
    update: Partial<Pick<PwaLoginSessionDoc, "sessionClaims">>,
    models: Models,
    db: Pick<BridgeDb, "findOneAndUpdateInDb"> = liveDb(),
    now: number = Date.now(),
): Promise<boolean> {
    const previous = await db.findOneAndUpdateInDb<PwaLoginSessionDoc>({
        category: CATEGORY,
        filter: {
            loginSessionId: doc.loginSessionId,
            provider,
            status: STATUS_PENDING,
            expiresAt: { $gt: new Date(now) },
            pairingCodeHash: doc.pairingCodeHash,
            codeAttempts: { $lt: MAX_PAIRING_CODE_ATTEMPTS },
        },
        update: { status: STATUS_ACCEPTED, pairingCodeHash: "", ...update },
        models,
    });
    return previous !== null;
}

/**
 * One-shot redeem: accepted → revoked for the poll-secret holder, wiping the
 * stored result. Returns the doc as it was (with its result) to exactly one
 * caller; null for every other / later caller.
 */
export async function consumeBridgeSession(
    params: {
        loginSessionId: string;
        provider: BridgeProvider;
        pollSecret: string;
        /** Extra equality guards (e.g. the gmail owner). */
        ownerFilter?: Record<string, string>;
    },
    models: Models,
    db: Pick<BridgeDb, "findOneAndUpdateInDb"> = liveDb(),
    now: number = Date.now(),
): Promise<PwaLoginSessionDoc | null> {
    return db.findOneAndUpdateInDb<PwaLoginSessionDoc>({
        category: CATEGORY,
        filter: {
            loginSessionId: params.loginSessionId,
            provider: params.provider,
            status: STATUS_ACCEPTED,
            pollSecretHash: hashBridgeSecret(params.pollSecret),
            expiresAt: { $gt: new Date(now) },
            ...(params.ownerFilter ?? {}),
        },
        update: { status: STATUS_REVOKED, ...WIPED_MATERIAL },
        models,
    });
}

/**
 * gmail callback (system browser): store the encrypted tokens once, on a
 * pending bridge started by exactly this tenant/userTenant. The tokens stay
 * inert until the user confirms with the pairing code AND the starting user
 * claims them; unclaimed ones are dropped with the doc by the TTL index.
 */
export async function captureGmailBridgeTokens(
    params: {
        loginSessionId: string;
        tenantId: string;
        userTenantId: string;
        email: string;
        encryptedCredentials: string;
        confirmNonce: string;
    },
    models: Models,
    db: Pick<BridgeDb, "findOneAndUpdateInDb"> = liveDb(),
    now: number = Date.now(),
): Promise<boolean> {
    const previous = await db.findOneAndUpdateInDb<PwaLoginSessionDoc>({
        category: CATEGORY,
        filter: {
            loginSessionId: params.loginSessionId,
            provider: "gmail",
            status: STATUS_PENDING,
            expiresAt: { $gt: new Date(now) },
            gmailTenantId: params.tenantId,
            gmailUserTenantId: params.userTenantId,
            confirmNonceHash: { $exists: false },
        },
        update: {
            gmailEmail: params.email,
            gmailCredentials: params.encryptedCredentials,
            confirmNonceHash: hashBridgeSecret(params.confirmNonce),
        },
        models,
    });
    return previous !== null;
}

/**
 * True when `loginSessionId` names an unexpired, still-pending bridge of
 * `provider` whose OAuth result was not captured yet (gmail state check).
 */
export async function isPendingBridgeSession(
    loginSessionId: string,
    provider: BridgeProvider,
    models: Models,
    db: Pick<BridgeDb, "getDataFromDb"> = liveDb(),
    now: number = Date.now(),
): Promise<boolean> {
    const doc = await getBridgeSession(loginSessionId, models, db);
    return isLivePendingBridge(doc, provider, now) && !doc.confirmNonceHash;
}
