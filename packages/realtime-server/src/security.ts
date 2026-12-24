import crypto from "crypto";

export const MIN_WS_SECRET_LENGTH = 32;

/** Events the app emits via `broadcastRealtimeEvent` (@moix197/helpers); anything else is rejected. */
export const BROADCAST_EVENTS = [
    "category:itemCreated",
    "category:itemUpdated",
    "category:itemDeleted",
    "category:itemChanged",
    "scope:refetch",
] as const;

export type BroadcastEvent = (typeof BROADCAST_EVENTS)[number];

export interface BroadcastRequest {
    tenantId: string;
    event: BroadcastEvent;
    payload: Record<string, unknown>;
    excludeSocketId?: string;
    targetUserTenantId?: string;
    targetUserTenantIds?: string[];
}

/** Server -> client events: exactly the broadcastable events, each with its payload object. */
export type ServerToClientEvents = {
    [E in BroadcastEvent]: (payload: Record<string, unknown>) => void;
};

/** Clients emit nothing the server listens to. */
export type ClientToServerEvents = Record<string, never>;

export type InterServerEvents = Record<string, never>;

/** Identity stored on `socket.data` by the authenticated handshake. */
export interface RealtimeSocketData {
    userId?: string;
    tenantId?: string;
    userTenantId?: string;
}

const DEV_ENVS = ["development", "local", "test"];

export function isDevEnv(nodeEnv: string | undefined): boolean {
    return DEV_ENVS.includes(nodeEnv || "development");
}

/** Returns the trimmed secret or throws: the server must not boot with a weak or missing WS_SECRET. */
export function requireWsSecret(raw: string | undefined): string {
    const secret = (raw || "").trim();
    if (secret.length < MIN_WS_SECRET_LENGTH) {
        throw new Error(
            `WS_SECRET must be set and at least ${MIN_WS_SECRET_LENGTH} characters (e.g. \`openssl rand -hex 32\`)`
        );
    }
    return secret;
}

// Same semantics as `timingSafeEqual` in @moix197/helpers (utils.ts); copied because
// realtime-server builds standalone (rootDir: src) and cannot import workspace packages.
export function safeEqual(a: string, b: string): boolean {
    const A = Buffer.from(a);
    const B = Buffer.from(b);
    return A.length === B.length && crypto.timingSafeEqual(A, B);
}

export function isBroadcastAuthorized(header: string | undefined, secret: string): boolean {
    if (!secret || !header) return false;
    return safeEqual(header.trim(), secret);
}

export function isObjectIdString(value: unknown): value is string {
    return typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
}

function isBroadcastEvent(value: unknown): value is BroadcastEvent {
    return typeof value === "string" && (BROADCAST_EVENTS as readonly string[]).includes(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): value is string | null | undefined {
    return value == null || typeof value === "string";
}

function isOptionalObjectIdList(value: unknown): value is string[] | null | undefined {
    return value == null || (Array.isArray(value) && value.every(isObjectIdString));
}

/** Validates a POST /broadcast body; returns null when anything is malformed or not allowlisted. */
export function parseBroadcastRequest(body: unknown): BroadcastRequest | null {
    if (!isPlainObject(body)) return null;
    const { tenantId, event, payload, excludeSocketId, targetUserTenantId, targetUserTenantIds } = body;
    if (!isObjectIdString(tenantId) || !isBroadcastEvent(event) || !isPlainObject(payload)) return null;
    if (!isOptionalString(excludeSocketId)) return null;
    if (targetUserTenantId != null && !isObjectIdString(targetUserTenantId)) return null;
    if (!isOptionalObjectIdList(targetUserTenantIds)) return null;
    return {
        tenantId,
        event,
        payload,
        excludeSocketId: excludeSocketId || undefined,
        targetUserTenantId: targetUserTenantId || undefined,
        targetUserTenantIds: targetUserTenantIds || undefined,
    };
}

/**
 * POST /disconnect body: exactly one target. `userId` drops every socket of
 * that user (ban / deletion); `userTenantId` drops the sockets of one tenant
 * membership (removed, deactivated or role changed); `tenantId` drops every
 * socket of a tenant (tenant deleted).
 */
export type DisconnectRequest = { userId: string } | { userTenantId: string } | { tenantId: string };

const DISCONNECT_TARGET_KEYS = ["userId", "userTenantId", "tenantId"] as const;

/** Validates a POST /disconnect body; returns null unless exactly one ObjectId target is given. */
export function parseDisconnectRequest(body: unknown): DisconnectRequest | null {
    if (!isPlainObject(body)) return null;
    const present = DISCONNECT_TARGET_KEYS.filter((key) => body[key] != null);
    if (present.length !== 1) return null;
    const [key] = present;
    if (key === undefined) return null; // unreachable: exactly one key is present
    const id = body[key];
    if (!isObjectIdString(id)) return null;
    if (key === "userId") return { userId: id };
    if (key === "userTenantId") return { userTenantId: id };
    return { tenantId: id };
}

/** Socket.IO room holding every socket connected to one tenant. */
export function tenantRoomFor(tenantId: string): string {
    return `tenant:${tenantId}`;
}

/** Socket.IO room holding every socket of one user (all tenants). */
export function userIdRoomFor(userId: string): string {
    return `uid:${userId}`;
}

/** Socket.IO room holding the sockets of one tenant membership. */
export function userTenantRoomFor(userTenantId: string): string {
    return `user:${userTenantId}`;
}

/** Room to disconnect for a validated /disconnect request. */
export function disconnectRoomFor(request: DisconnectRequest): string {
    if ("userId" in request) return userIdRoomFor(request.userId);
    if ("userTenantId" in request) return userTenantRoomFor(request.userTenantId);
    return tenantRoomFor(request.tenantId);
}

function toOrigin(url: string): string | null {
    try {
        return new URL(url.trim()).origin;
    } catch {
        return null;
    }
}

/**
 * Browser origins allowed to connect with credentials: REALTIME_ALLOWED_ORIGINS (comma list),
 * else NEXTAUTH_URL / AUTH_URL. Returns null (any origin) only in dev; throws in production when empty.
 */
export function resolveAllowedOrigins(env: Record<string, string | undefined>): string[] | null {
    const explicit = (env.REALTIME_ALLOWED_ORIGINS || "").split(",").filter((s) => s.trim());
    const sources = explicit.length ? explicit : [env.NEXTAUTH_URL, env.AUTH_URL].filter((s): s is string => !!s);
    const origins = [...new Set(sources.map(toOrigin).filter((o): o is string => !!o))];
    if (origins.length) return origins;
    if (isDevEnv(env.NODE_ENV)) return null;
    throw new Error("No allowed origins: set REALTIME_ALLOWED_ORIGINS or NEXTAUTH_URL for the realtime server");
}

/** Requests without an Origin header (server-to-server, health checks) are not browser CSRF vectors. */
export function isOriginAllowed(origin: string | undefined, allowed: string[] | null): boolean {
    if (!origin || allowed === null) return true;
    return allowed.includes(origin);
}
