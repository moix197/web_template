/**
 * Batch session re-validation for the realtime server's periodic re-check
 * (`POST /api/realtime/sessions`, WS_SECRET-protected). Each entry is the
 * identity a socket proved at handshake; it stays valid only while the user
 * exists and is not banned, the membership is `active` in that tenant, and the
 * tenant still exists. Server-only.
 */
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { timingSafeEqual } from "@moix197/helpers/src/utils";
import { isBannedSystemRole } from "./sessionUser";

/** Max sessions per request; the realtime server batches at or below this. */
export const MAX_REALTIME_SESSION_BATCH = 100;
const MIN_WS_SECRET_LENGTH = 32;
const ACTIVE_MEMBERSHIP = "active";

export interface RealtimeSession {
    userId: string;
    userTenantId: string;
    tenantId: string;
}

type DbDoc = Record<string, unknown>;

/** `getDataFromDb` (`@moix197/db/server`), injected to keep this module pure. */
export type GetDataFromDb = (args: {
    category: string;
    data: Record<string, unknown>;
    models: unknown;
    select?: string;
    limit?: number;
}) => Promise<DbDoc[]>;

/** Constant-time `x-ws-secret` check; fails closed when the secret is unset or weak. */
export function isRealtimeServerAuthorized(header: string | null | undefined, secret: string | undefined): boolean {
    const expected = (secret || "").trim();
    if (expected.length < MIN_WS_SECRET_LENGTH || !header) return false;
    return timingSafeEqual(header.trim(), expected);
}

function toRealtimeSession(value: unknown): RealtimeSession | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const { userId, userTenantId, tenantId } = value as Record<string, unknown>;
    if (!isObjectIdString(userId) || !isObjectIdString(userTenantId) || !isObjectIdString(tenantId)) return null;
    return { userId, userTenantId, tenantId };
}

/** `{ sessions: [...] }` with 1..MAX ObjectId-only entries; null when anything is malformed. */
export function parseRealtimeSessionBatch(body: unknown): RealtimeSession[] | null {
    const list = (body as { sessions?: unknown } | null)?.sessions;
    if (!Array.isArray(list) || list.length === 0 || list.length > MAX_REALTIME_SESSION_BATCH) return null;
    const sessions = list.map(toRealtimeSession);
    return sessions.every((s): s is RealtimeSession => s !== null) ? sessions : null;
}

const idOf = (value: unknown): string => String(value ?? "");
const unique = (ids: string[]): string[] => [...new Set(ids)];

async function findActiveUserIds(userIds: string[], models: unknown, getDataFromDb: GetDataFromDb) {
    const users = await getDataFromDb({
        category: "users",
        data: { _id: { $in: userIds } },
        models,
        select: "_id role",
        limit: userIds.length,
    });
    return new Set(users.filter((u) => !isBannedSystemRole(u.role)).map((u) => idOf(u._id)));
}

/** Active memberships keyed by id, always filtered by tenantId + status. */
async function findActiveMemberships(sessions: RealtimeSession[], models: unknown, getDataFromDb: GetDataFromDb) {
    const memberships = await getDataFromDb({
        category: "userTenants",
        data: {
            tenantId: { $in: unique(sessions.map((s) => s.tenantId)) },
            _id: { $in: sessions.map((s) => s.userTenantId) },
            status: ACTIVE_MEMBERSHIP,
        },
        models,
        select: "_id userId tenantId",
        limit: sessions.length,
    });
    return new Map(memberships.map((m) => [idOf(m._id), m]));
}

async function findExistingTenantIds(tenantIds: string[], models: unknown, getDataFromDb: GetDataFromDb) {
    const tenants = await getDataFromDb({
        category: "tenants",
        data: { _id: { $in: tenantIds } },
        models,
        select: "_id",
        limit: tenantIds.length,
    });
    return new Set(tenants.map((t) => idOf(t._id)));
}

/**
 * Returns the `userTenantId`s whose session is no longer valid. Throws on a DB
 * failure (the caller answers 5xx and the realtime server keeps its sockets).
 */
export async function findInvalidRealtimeSessions(
    sessions: RealtimeSession[],
    { models, getDataFromDb }: { models: unknown; getDataFromDb: GetDataFromDb },
): Promise<string[]> {
    const [activeUsers, memberships, tenants] = await Promise.all([
        findActiveUserIds(unique(sessions.map((s) => s.userId)), models, getDataFromDb),
        findActiveMemberships(sessions, models, getDataFromDb),
        findExistingTenantIds(unique(sessions.map((s) => s.tenantId)), models, getDataFromDb),
    ]);
    const isValid = (s: RealtimeSession) => {
        const membership = memberships.get(s.userTenantId);
        return (
            activeUsers.has(s.userId) &&
            tenants.has(s.tenantId) &&
            idOf(membership?.userId) === s.userId &&
            idOf(membership?.tenantId) === s.tenantId
        );
    };
    return unique(sessions.filter((s) => !isValid(s)).map((s) => s.userTenantId));
}
