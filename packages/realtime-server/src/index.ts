import { config } from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import http from "http";
import express from "express";
import cors from "cors";
import { Server as IOServer } from "socket.io";
import * as cookie from "cookie";
import {
    disconnectRoomFor,
    isBroadcastAuthorized,
    isObjectIdString,
    isOriginAllowed,
    parseBroadcastRequest,
    parseDisconnectRequest,
    requireWsSecret,
    resolveAllowedOrigins,
    userIdRoomFor,
    userTenantRoomFor,
} from "./security.js";

// ES module equivalent of __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment-specific .env file
const NODE_ENV = process.env.NODE_ENV || 'development';

if (NODE_ENV === 'development' || NODE_ENV === 'local') {
    // Local dev: load from base-app .env.local
    config({ path: resolve(__dirname, "../../../apps/base-app/.env.local") });
    console.log('[WS] Loading env from apps/base-app/.env.local');
} else {
    // Staging/Production: Docker/PM2 provides env vars via process.env
    console.log('[WS] Using environment variables from process.env');
}

const WS_PORT = Number(process.env.WS_PORT || 4001);
const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
const AUTH_FETCH_TIMEOUT_MS = 5000;

// Fail closed: refuse to boot with a weak secret or (in production) no origin allowlist
let WS_SECRET: string;
let ALLOWED_ORIGINS: string[] | null;
try {
    WS_SECRET = requireWsSecret(process.env.WS_SECRET);
    ALLOWED_ORIGINS = resolveAllowedOrigins(process.env);
} catch (e) {
    console.error("[WS] Refusing to start:", (e as Error).message);
    process.exit(1);
}
if (ALLOWED_ORIGINS === null) {
    console.warn("[WS] No REALTIME_ALLOWED_ORIGINS/NEXTAUTH_URL set; accepting any origin (dev only)");
}

const corsOrigin = ALLOWED_ORIGINS ?? true;

const app = express();
app.use(cors({ origin: corsOrigin, credentials: true }));

// LIMIT body size a bit to avoid accidental big posts
app.use(express.json({ limit: "64kb" }));

// ↓ make request logging optional (env DEBUG_WS=1), otherwise quiet
const DEBUG_WS = process.env.DEBUG_WS === "1";
app.use((req, _res, next) => {
    if (DEBUG_WS) {
        console.log(
            "[WS] HTTP",
            req.method,
            req.path,
            "has-secret?",
            !!req.header("x-ws-secret")
        );
    }
    next();
});

app.get("/health", (_req, res) => {
    // Phase 2: Enhanced health check with metrics
    const connectedClients = io?.engine?.clientsCount || 0;
    const memoryUsage = process.memoryUsage();

    res.json({
        ok: true,
        status: "healthy",
        timestamp: new Date().toISOString(),
        service: "realtime-server",
        metrics: {
            connectedClients,
            uptime: Math.floor(process.uptime()),
            memory: {
                heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024) + "MB",
                heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024) + "MB",
                rss: Math.round(memoryUsage.rss / 1024 / 1024) + "MB",
            },
        },
    });
});

app.post("/broadcast", (req, res) => {
    if (!isBroadcastAuthorized(req.header("x-ws-secret"), WS_SECRET))
        return res.status(401).json({ error: "unauthorized" });

    const parsed = parseBroadcastRequest(req.body);
    if (!parsed) return res.status(400).json({ error: "bad request" });

    const {
        tenantId,
        event,
        payload,
        excludeSocketId,
        targetUserTenantId,
        targetUserTenantIds,
    } = parsed;

    // Priority 1: Batch broadcast to multiple users (SECURE)
    if (targetUserTenantIds) {
        targetUserTenantIds.forEach((userId) => {
            const room = userTenantRoomFor(userId);
            (excludeSocketId
                ? io.to(room).except(excludeSocketId)
                : io.to(room)
            ).emit(event, payload);
        });
        console.log(
            `[HTTP] batch broadcast → ${targetUserTenantIds.length} users for ${event}`
        );
        return res.json({ ok: true, recipients: targetUserTenantIds.length });
    }

    // Priority 2: Single user broadcast (SECURE)
    if (targetUserTenantId) {
        const room = userTenantRoomFor(targetUserTenantId);
        (excludeSocketId
            ? io.to(room).except(excludeSocketId)
            : io.to(room)
        ).emit(event, payload);
        console.log(
            `[HTTP] user broadcast → ${targetUserTenantId} for ${event}`
        );
        return res.json({ ok: true, recipients: 1 });
    }

    // Priority 3: Tenant-wide broadcast (LESS SECURE - use sparingly)
    const room = roomFor(tenantId);
    (excludeSocketId ? io.to(room).except(excludeSocketId) : io.to(room)).emit(
        event,
        payload
    );
    console.log(
        `[HTTP] tenant broadcast → tenant:${tenantId} for ${event} (WARNING: tenant-wide)`
    );
    return res.json({ ok: true, recipients: "tenant-wide" });
});

// Server-to-server control path: drop a banned user's or changed membership's
// live sockets. Clients reconnect only through the authenticated handshake,
// which re-checks the session and the active membership.
app.post("/disconnect", async (req, res) => {
    if (!isBroadcastAuthorized(req.header("x-ws-secret"), WS_SECRET))
        return res.status(401).json({ error: "unauthorized" });

    const parsed = parseDisconnectRequest(req.body);
    if (!parsed) return res.status(400).json({ error: "bad request" });

    const room = disconnectRoomFor(parsed);
    const sockets = await io.in(room).fetchSockets();
    io.in(room).disconnectSockets(true);
    console.log(`[HTTP] disconnect → ${room} (${sockets.length} sockets)`);
    return res.json({ ok: true, disconnected: sockets.length });
});

const server = http.createServer(app);

// Cap Socket.IO buffer (prevents huge messages)
const io: IOServer = new IOServer(server, {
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

        const data = await response.json();
        if (data.err) {
            console.error("[WS] UserTenant not found:", data.message);
            return next(new Error("User tenant not found"));
        }

        const { userId, userTenantId } = data.result ?? {};
        if (!isObjectIdString(userId) || !isObjectIdString(userTenantId)) {
            return next(new Error("User tenant not found"));
        }

        // Store authenticated data in socket
        socket.data.userId = userId;
        socket.data.tenantId = tenantId;
        socket.data.userTenantId = userTenantId;

        // Auto-join tenant, membership and user rooms (the last two are
        // the targets of POST /disconnect)
        socket.join(roomFor(tenantId));
        socket.join(userTenantRoomFor(userTenantId));
        socket.join(userIdRoomFor(userId));

        next();
    } catch (error) {
        console.error("[WS] Authentication error:", error);
        next(new Error("Authentication failed"));
    }
});

io.on("connection", (socket) => {
    console.log("[WS] Client connected:", socket.id);
    // Rooms already joined via middleware - no manual join needed
});

function roomFor(tenantId: string) {
    return `tenant:${tenantId}`;
}

server.listen(WS_PORT, () => {
    console.log(`Realtime server on :${WS_PORT}`);
});

const httpServer = server; // your created http.createServer(app)

function shutdown() {
    console.log("Shutting down realtime server...");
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
