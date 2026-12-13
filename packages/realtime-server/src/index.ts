import { config } from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import http from "http";
import { Server as IOServer } from "socket.io";
import * as cookie from "cookie";
import {
    isObjectIdString,
    isOriginAllowed,
    resolveAllowedOrigins,
    tenantRoomFor,
    userIdRoomFor,
    userTenantRoomFor,
} from "./security.js";
import { createHttpApp, type RealtimeServer } from "./httpApp.js";
import { resolveWsSecret } from "./appSecret.js";
import { readField } from "./readField.js";
import {
    createAppSessionChecker,
    createSessionRechecker,
    parseRecheckIntervalMs,
    toTrackedSession,
} from "./sessionRecheck.js";

// ES module equivalent of __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment-specific .env file
const NODE_ENV = process.env.NODE_ENV || 'development';

if (NODE_ENV === 'development' || NODE_ENV === 'local') {
    // Local dev: load from base-app .env.local
    config({ path: resolve(__dirname, "../../../apps/base-app/.env.local"), quiet: true });
    console.log('[WS] Loading env from apps/base-app/.env.local');
} else {
    // Staging/Production: Docker/PM2 provides env vars via process.env
    console.log('[WS] Using environment variables from process.env');
}

const WS_PORT = Number(process.env.WS_PORT || 4001);
const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
const AUTH_FETCH_TIMEOUT_MS = 5000;

// Fail closed: refuse to boot with a weak/missing secret (explicit WS_SECRET, else derived from APP_SECRET) or (in production) no origin allowlist
let WS_SECRET: string;
let ALLOWED_ORIGINS: string[] | null;
let RECHECK_INTERVAL_MS: number;
try {
    WS_SECRET = resolveWsSecret(process.env);
    ALLOWED_ORIGINS = resolveAllowedOrigins(process.env);
    RECHECK_INTERVAL_MS = parseRecheckIntervalMs(process.env.REALTIME_SESSION_RECHECK_MS);
} catch (e) {
    console.error("[WS] Refusing to start:", (e as Error).message);
    process.exit(1);
}
if (ALLOWED_ORIGINS === null) {
    console.warn("[WS] No REALTIME_ALLOWED_ORIGINS/NEXTAUTH_URL set; accepting any origin (dev only)");
}

const corsOrigin = ALLOWED_ORIGINS ?? true;

const app = createHttpApp({
    getIo: () => io,
    wsSecret: WS_SECRET,
    corsOrigin,
    debug: process.env.DEBUG_WS === "1",
});

const server = http.createServer(app);

// Cap Socket.IO buffer (prevents huge messages)
const io: RealtimeServer = new IOServer(server, {
    cors: { origin: corsOrigin, credentials: true },
    // Browsers don't apply CORS to WebSocket upgrades; check Origin here too
    allowRequest: (req, callback) =>
        callback(null, isOriginAllowed(req.headers.origin, ALLOWED_ORIGINS)),
    path: "/socket.io",
    maxHttpBufferSize: 1e5, // ~100 KB
});

// Authentication middleware - verify session and auto-join rooms
io.use(async (socket, next) => {
    try {
        // Get cookies from handshake
        const cookieHeader = socket.handshake.headers.cookie;
        if (!cookieHeader) {
            return next(new Error("No cookies provided"));
        }

        // Parse cookies
        const cookies = cookie.parse(cookieHeader);

        // Auth.js v5 session token (HTTP + HTTPS names).
        // v4 names kept as fallback so in-flight sessions from before the
        // v5 migration don't get disconnected; remove after one deploy cycle.
        const sessionToken =
            cookies["authjs.session-token"] ||                 // v5 HTTP (dev)
            cookies["__Secure-authjs.session-token"] ||        // v5 HTTPS (prod)
            cookies["next-auth.session-token"] ||              // v4 fallback
            cookies["__Secure-next-auth.session-token"];       // v4 HTTPS fallback

        if (!sessionToken) {
            return next(new Error("No session token found"));
        }

        // Get tenantId from query params (passed by client)
        const tenantId = socket.handshake.query.tenantId;
        if (!isObjectIdString(tenantId)) {
            return next(new Error("Invalid tenantId"));
        }

        // Validate session and fetch userTenantId from API
        // The API will use NextAuth to validate the session token
        const response = await fetch(
            `${API_URL}/api/getUserTenantForSocket?tenantId=${encodeURIComponent(
                tenantId
            )}`,
            {
                method: "GET",
                headers: {
                    // forward cookies exactly as we received them from the client handshake
                    cookie: cookieHeader,
                },
                signal: AbortSignal.timeout(AUTH_FETCH_TIMEOUT_MS),
            }
        );

        if (!response.ok) {
            console.error(
                "[WS] Failed to fetch userTenant:",
                response.statusText
            );
            return next(new Error("Failed to fetch user tenant"));
        }

        // Untrusted JSON: reads keep direct-access semantics (null body throws → catch).
        const data: unknown = await response.json();
        if (readField(data, "err")) {
            console.error("[WS] UserTenant not found:", readField(data, "message"));
            return next(new Error("User tenant not found"));
        }

        const result = readField(data, "result") ?? {};
        const userId = readField(result, "userId");
        const userTenantId = readField(result, "userTenantId");
        if (!isObjectIdString(userId) || !isObjectIdString(userTenantId)) {
            return next(new Error("User tenant not found"));
        }

        // Store authenticated data in socket
        socket.data.userId = userId;
        socket.data.tenantId = tenantId;
        socket.data.userTenantId = userTenantId;

        // Auto-join tenant, membership and user rooms (the last two are
        // the targets of POST /disconnect)
        socket.join(tenantRoomFor(tenantId));
        socket.join(userTenantRoomFor(userTenantId));
        socket.join(userIdRoomFor(userId));

        next();
    } catch (error) {
        console.error("[WS] Authentication error:", error);
        next(new Error("Authentication failed"));
    }
});

// Re-validates every connected membership against the app (lost /disconnect
// calls, handshake-vs-ban races, deleted tenants).
const sessionRechecker = createSessionRechecker({
    intervalMs: RECHECK_INTERVAL_MS,
    listSessions: () =>
        [...io.of("/").sockets.values()]
            .map((socket) => toTrackedSession(socket.data))
            .filter((session) => session !== null),
    checkSessions: createAppSessionChecker({ apiUrl: API_URL, wsSecret: WS_SECRET }),
    disconnectMembership: (userTenantId) => io.in(userTenantRoomFor(userTenantId)).disconnectSockets(true),
});

io.on("connection", (socket) => {
    console.log("[WS] Client connected:", socket.id);
    // Rooms already joined via middleware - no manual join needed.
    // Covers a ban that committed between this handshake's auth and its room join.
    const session = toTrackedSession(socket.data);
    if (session) sessionRechecker.recheckSoon(session);
});

server.listen(WS_PORT, () => {
    console.log(`Realtime server on :${WS_PORT}`);
    sessionRechecker.start();
});

const httpServer = server; // your created http.createServer(app)

function shutdown() {
    console.log("Shutting down realtime server...");
    sessionRechecker.stop();
    io.close(); // stop accepting new connections
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000); // hard exit if something hangs
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("uncaughtException", (e) => {
    console.error(e);
    shutdown();
});
