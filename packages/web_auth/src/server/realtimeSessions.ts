/**
 * Realtime session admission, shared by the socket handshake
 * (`/api/getUserTenantForSocket`) and the realtime server's periodic batch
 * re-check (`POST /api/realtime/sessions`, WS_SECRET-protected). Both apply
 * `isRealtimeSessionAdmissible`, so a session the handshake would refuse is
 * also reported invalid by the re-check. Server-only.
 */
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { timingSafeEqual } from "@moix197/helpers/src/utils";
import type { MembershipStatus } from "@moix197/helpers/src/types/statusTypes";
import type { ForwardedModels } from "@moix197/helpers/src/types/modelTypes";
import { isBannedSystemRole } from "./sessionUser";
import { getIndustryRoleRegistry } from "@moix197/auth/config";
import { expandPermissions, roleAllowed } from "./helpers";

/** Max sessions per request; the realtime server batches at or below this. */
export const MAX_REALTIME_SESSION_BATCH = 100;
const MIN_WS_SECRET_LENGTH = 32;
const ACTIVE_MEMBERSHIP: MembershipStatus = "active";

/** `users.role` values admitted to the realtime server (handshake auth + re-check). */
export const REALTIME_SYSTEM_ROLES: readonly string[] = ["owner", "user", "viewer"];

/**
 * `userTenants.role` values admitted to the realtime server (handshake auth +
 * re-check): every role of the role registry that holds a permission, so a new
 * industry's roles get live updates without a list to maintain here. Roles
 * without any (`guest`) can read nothing, so there is nothing to refresh.
 * Tenant-wide events carry only category, id and change type; the client
 * refetches through the API, which applies permissions and visibility.
 */
export function realtimeTenantRoles(): string[] {
    const roles = Object.entries(getIndustryRoleRegistry()).flatMap(([industry, templates]) =>
        Object.keys(templates).filter((role) => expandPermissions(industry, role).size > 0),
    );
    return [...new Set(roles)];
}

export interface RealtimeSession {
    userId: string;
    userTenantId: string;
    tenantId: string;
}

/** What admission depends on; null user/membership = not found. */
export interface RealtimeAdmissionFacts {
    user: { role?: unknown } | null;
    membership: { status?: unknown; role?: unknown } | null;
    tenantExists: boolean;
}

const roleOf = (role: unknown): string | null => (typeof role === "string" ? role : null);

/**
 * The one realtime admission rule: the user exists and is not banned, its
 * system role and the membership's tenant role are admitted, the membership
 * is `active` and the tenant still exists.
 */
export function isRealtimeSessionAdmissible({ user, membership, tenantExists }: RealtimeAdmissionFacts): boolean {
    if (!user || isBannedSystemRole(user.role) || !tenantExists) return false;
    if (!membership || membership.status !== ACTIVE_MEMBERSHIP) return false;
    return (
        roleAllowed([...REALTIME_SYSTEM_ROLES], roleOf(user.role)) &&
        roleAllowed(realtimeTenantRoles(), roleOf(membership.role))
    );
}

/** Admission facts from a resolved handshake auth (`requireUserWithRole` result, tenantId populated). */
export function realtimeAdmissionFromAuth({
    userToken,
    userTenant,
}: {
    userToken: unknown;
    userTenant: { status?: unknown; role?: unknown; tenantId?: { _id?: unknown } | null } | null | undefined;
}): RealtimeAdmissionFacts {
    const role = (userToken as { role?: unknown } | null | undefined)?.role;
    return {
        user: userToken ? { role } : null,
        membership: userTenant ?? null,
        tenantExists: userTenant?.tenantId?._id != null,
    };
}

type DbDoc = Record<string, unknown>;

/** `getDataFromDb` (`@moix197/db/server`), injected to keep this module pure. */
export type GetDataFromDb = (args: {
    category: string;
    data: Record<string, unknown>;
    models: ForwardedModels;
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

async function findUsersById(userIds: string[], models: ForwardedModels, getDataFromDb: GetDataFromDb) {
    const users = await getDataFromDb({
        category: "users",
        data: { _id: { $in: userIds } },
        models,
        select: "_id role",
        limit: userIds.length,
    });
    return new Map(users.map((u) => [idOf(u._id), u]));
}

/** Active memberships keyed by id, always filtered by tenantId + status. */
async function findActiveMemberships(sessions: RealtimeSession[], models: ForwardedModels, getDataFromDb: GetDataFromDb) {
    const memberships = await getDataFromDb({
        category: "userTenants",
        data: {
            tenantId: { $in: unique(sessions.map((s) => s.tenantId)) },
            _id: { $in: sessions.map((s) => s.userTenantId) },
            status: ACTIVE_MEMBERSHIP,
        },
        models,
        select: "_id userId tenantId role status",
        limit: sessions.length,
    });
    return new Map(memberships.map((m) => [idOf(m._id), m]));
}

async function findExistingTenantIds(tenantIds: string[], models: ForwardedModels, getDataFromDb: GetDataFromDb) {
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
    { models, getDataFromDb }: { models: ForwardedModels; getDataFromDb: GetDataFromDb },
): Promise<string[]> {
    const [users, memberships, tenants] = await Promise.all([
        findUsersById(unique(sessions.map((s) => s.userId)), models, getDataFromDb),
        findActiveMemberships(sessions, models, getDataFromDb),
        findExistingTenantIds(unique(sessions.map((s) => s.tenantId)), models, getDataFromDb),
    ]);
    const isValid = (s: RealtimeSession) => {
        const membership = memberships.get(s.userTenantId);
        // The membership must still be this session's identity before the shared rule applies.
        const ownsMembership = idOf(membership?.userId) === s.userId && idOf(membership?.tenantId) === s.tenantId;
        return (
            ownsMembership &&
            isRealtimeSessionAdmissible({
                user: users.get(s.userId) ?? null,
                membership: membership ?? null,
                tenantExists: tenants.has(s.tenantId),
            })
        );
    };
    return unique(sessions.filter((s) => !isValid(s)).map((s) => s.userTenantId));
}
