import express from "express";
import cors from "cors";
import type { Server as IOServer } from "socket.io";
import { readOptionalField } from "./readField.js";
import {
    disconnectRoomFor,
    isBroadcastAuthorized,
    parseBroadcastRequest,
    parseDisconnectRequest,
    tenantRoomFor,
    userTenantRoomFor,
    type ClientToServerEvents,
    type InterServerEvents,
    type RealtimeSocketData,
    type ServerToClientEvents,
} from "./security.js";

/** The realtime Socket.IO server, typed by its events and socket data. */
export type RealtimeServer = IOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    RealtimeSocketData
>;

/** Answers errors with JSON (4xx keeps its status, anything else is a 500) instead of express's default HTML page. */
export const jsonErrorHandler: express.ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status: unknown = readOptionalField(error, "status");
    const isClientError = typeof status === "number" && status >= 400 && status < 500;
    res.status(isClientError ? status : 500).json({ error: isClientError ? "bad request" : "internal error" });
};

/**
 * HTTP side of the realtime server: /health plus the WS_SECRET-protected
 * server-to-server control routes (/broadcast, /disconnect). `getIo` is lazy
 * because Socket.IO attaches to the http server created from this app.
 */
export function createHttpApp({
    getIo,
    wsSecret,
    corsOrigin,
    debug = false,
}: {
    getIo: () => RealtimeServer;
    wsSecret: string;
    corsOrigin: string[] | true;
    debug?: boolean;
}): express.Express {
    const app = express();
    app.use(cors({ origin: corsOrigin, credentials: true }));

    // LIMIT body size a bit to avoid accidental big posts
    app.use(express.json({ limit: "64kb" }));

    // Request logging is optional (env DEBUG_WS=1), otherwise quiet
    app.use((req, _res, next) => {
        if (debug) {
            console.log("[WS] HTTP", req.method, req.path, "has-secret?", !!req.header("x-ws-secret"));
        }
        next();
    });

    app.get("/health", (_req, res) => {
        const connectedClients = getIo()?.engine?.clientsCount || 0;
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
        if (!isBroadcastAuthorized(req.header("x-ws-secret"), wsSecret))
            return res.status(401).json({ error: "unauthorized" });

        const parsed = parseBroadcastRequest(req.body);
        if (!parsed) return res.status(400).json({ error: "bad request" });

        const { tenantId, event, payload, excludeSocketId, targetUserTenantId, targetUserTenantIds } = parsed;
        const io = getIo();
        const emitTo = (room: string) =>
            (excludeSocketId ? io.to(room).except(excludeSocketId) : io.to(room)).emit(event, payload);

        // Priority 1: Batch broadcast to multiple users (SECURE)
        if (targetUserTenantIds) {
            targetUserTenantIds.forEach((id) => emitTo(userTenantRoomFor(id)));
            console.log(`[HTTP] batch broadcast → ${targetUserTenantIds.length} users for ${event}`);
            return res.json({ ok: true, recipients: targetUserTenantIds.length });
        }

        // Priority 2: Single user broadcast (SECURE)
        if (targetUserTenantId) {
            emitTo(userTenantRoomFor(targetUserTenantId));
            console.log(`[HTTP] user broadcast → ${targetUserTenantId} for ${event}`);
            return res.json({ ok: true, recipients: 1 });
        }

        // Priority 3: Tenant-wide broadcast (LESS SECURE - use sparingly)
        emitTo(tenantRoomFor(tenantId));
        console.log(`[HTTP] tenant broadcast → tenant:${tenantId} for ${event} (WARNING: tenant-wide)`);
        return res.json({ ok: true, recipients: "tenant-wide" });
    });

    // Server-to-server control path: drop the live sockets of a banned user, a
    // changed membership or a deleted tenant. Clients reconnect only through the
    // authenticated handshake, which re-checks the session and the membership.
    app.post("/disconnect", (req, res) => {
        if (!isBroadcastAuthorized(req.header("x-ws-secret"), wsSecret))
            return res.status(401).json({ error: "unauthorized" });

        const parsed = parseDisconnectRequest(req.body);
        if (!parsed) return res.status(400).json({ error: "bad request" });

        const room = disconnectRoomFor(parsed);
        getIo().in(room).disconnectSockets(true);
        console.log(`[HTTP] disconnect → ${room}`);
        return res.json({ ok: true });
    });

    // Malformed / oversized JSON: answer without express's default HTML page (stack trace outside production).
    app.use(jsonErrorHandler);

    return app;
}
