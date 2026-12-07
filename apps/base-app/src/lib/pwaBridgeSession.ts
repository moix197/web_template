/**
 * pwaBridgeSession — pure session helpers for the PWA OAuth bridge.
 *
 * All functions accept `models` as an injected dependency so they can be
 * exercised in unit tests without a live MongoDB connection.
 *
 * Status values: "pending" → "accepted" (from RequestStatusValues in
 * @moix197/helpers/src/types/statusTypes.ts)
 */
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import type { Models } from "@moix197/db/server";
import { UserFacingError } from "@moix197/next-server";
import { RequestStatusValues, type RequestStatus } from "@moix197/helpers";
import type { PwaLoginSessionDoc } from "@/data/models/PwaLoginSession.model";

export const ALLOWED_PROVIDERS = ["google", "gmail"] as const;
type AllowedProvider = (typeof ALLOWED_PROVIDERS)[number];

const STATUS_PENDING: RequestStatus = RequestStatusValues[0];   // "pending"
const STATUS_ACCEPTED: RequestStatus = RequestStatusValues[1];  // "accepted"

/** TTL for a bridge session: 300 seconds (5 minutes). */
const SESSION_TTL_MS = 300_000;

type DbFunctions = {
    addItemToDb: typeof addItemToDb;
    getDataFromDb: typeof getDataFromDb;
    updateItemFromDb: typeof updateItemFromDb;
};

/**
 * Validate that `provider` is one of the allowed values.
 * Throws `UserFacingError` for any other value.
 */
function assertValidProvider(provider: unknown): asserts provider is AllowedProvider {
    if (!ALLOWED_PROVIDERS.includes(provider as AllowedProvider)) {
        throw new UserFacingError({ key: "errors.invalidProvider", statusCode: 400 });
    }
}

/**
 * Create a new bridge session document in `pwaLoginSessions`.
 *
 * @param loginSessionId - Server-generated UUID (from `crypto.randomUUID()`).
 *                         Never accept a client-supplied value.
 * @param provider        - OAuth provider ("google" | "gmail")
 * @param models          - Mongoose model registry
 * @param db              - Injected DB functions (defaults to live @moix197/db)
 * @returns The inserted document (includes `_id`, `loginSessionId`, `expiresAt`)
 */
export async function createBridgeSession(
    loginSessionId: string,
    provider: string,
    models: Models,
    db: DbFunctions = { addItemToDb, getDataFromDb, updateItemFromDb },
) {
    assertValidProvider(provider);

    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    const doc = await db.addItemToDb<PwaLoginSessionDoc>({
        category: "pwaLoginSessions",
        data: {
            loginSessionId,
            provider,
            status: STATUS_PENDING,
            expiresAt,
        },
        models,
    });

    return doc;
}

/**
 * Look up a bridge session by `loginSessionId`.
 *
 * @returns The document, or `null` if not found (treat as expired on the client).
 */
export async function getBridgeSession(
    loginSessionId: string,
    models: Models,
    db: Pick<DbFunctions, "getDataFromDb"> = { getDataFromDb },
) {
    const results = await db.getDataFromDb<PwaLoginSessionDoc>({
        category: "pwaLoginSessions",
        data: { loginSessionId },
        models,
    });

    if (!results || (Array.isArray(results) && results.length === 0)) {
        return null;
    }

    return Array.isArray(results) ? results[0] : results;
}

/**
 * Mark a bridge session as accepted and store the session token.
 *
 * Idempotent: calling this a second time on a doc that is already
 * "accepted" is a no-op (no error thrown, no double-write).
 *
 * @param loginSessionId - The UUID of the bridge session to complete
 * @param sessionToken   - The raw NextAuth session token to store
 * @param models         - Mongoose model registry
 * @param db             - Injected DB functions (defaults to live @moix197/db)
 */
export async function completeBridgeSession(
    loginSessionId: string,
    sessionToken: string,
    models: Models,
    db: DbFunctions = { addItemToDb, getDataFromDb, updateItemFromDb },
) {
    const existing = await getBridgeSession(loginSessionId, models, db);

    // Idempotent: already completed — nothing to do
    if (!existing || existing.status === STATUS_ACCEPTED) {
        return existing;
    }

    const updated = await db.updateItemFromDb({
        id: existing._id.toString(),
        category: "pwaLoginSessions",
        data: { status: STATUS_ACCEPTED, sessionToken },
        models,
    });

    return updated;
}

/**
 * True when `loginSessionId` names an unexpired, still-pending bridge session
 * for `provider`. Used to accept OAuth callbacks that finish in the system
 * browser (no PWA cookies there).
 */
export async function isPendingBridgeSession(
    loginSessionId: string,
    provider: AllowedProvider,
    models: Models,
    db: Pick<DbFunctions, "getDataFromDb"> = { getDataFromDb },
    now: number = Date.now(),
): Promise<boolean> {
    const session = await getBridgeSession(loginSessionId, models, db);
    if (!session || session.provider !== provider) return false;
    if (session.status !== STATUS_PENDING) return false;
    const expiresAt = new Date(session.expiresAt).getTime();
    return Number.isFinite(expiresAt) && expiresAt > now;
}
