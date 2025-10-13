import { config } from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import http from "http";
import express from "express";
import cors from "cors";
import { Server as IOServer } from "socket.io";

// ES module equivalent of __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load from apps/base-app/.env.local for local dev
// PM2 overrides these via env_file in production
config({ path: resolve(__dirname, "../../../apps/base-app/.env.local") });

const WS_PORT = Number(process.env.WS_PORT || 4001);
const WS_SECRET = (process.env.WS_SECRET || "").trim(); // trim once

const app = express();
app.use(cors({ origin: true, credentials: true }));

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

console.log("[WS] boot. secret length:", WS_SECRET.length);

app.get("/whoami", (_req, res) =>
    res.json({ pid: process.pid, wsSecretLen: WS_SECRET.length })
);

app.get("/health", (_req, res) => res.json({ ok: true }));

app.post("/broadcast", (req, res) => {
    const secret = (req.header("x-ws-secret") || "").trim();

    // ❌ do not log the secret values; just compare
    if (secret !== WS_SECRET)
        return res.status(401).json({ error: "unauthorized" });

    const { tenantId, event, payload, excludeSocketId, targetUserTenantId } = req.body as {
        tenantId: string;
        event: string;
        payload: any;
        excludeSocketId?: string | null;
        targetUserTenantId?: string | null;
    };

    if (!tenantId || !event || !payload)
        return res.status(400).json({ error: "bad request" });

    console.log("[HTTP] broadcast →", { tenantId, event, targetUserTenantId });

    // If targetUserTenantId is provided, broadcast to user room only
    // Otherwise, broadcast to tenant room (all users in tenant)
    const room = targetUserTenantId ? userRoomFor(targetUserTenantId) : roomFor(tenantId);

    // optional echo-skip; harmless if excludeSocketId is undefined
    (excludeSocketId ? io.to(room).except(excludeSocketId) : io.to(room)).emit(
        event,
        payload
    );

    return res.json({ ok: true });
});

const server = http.createServer(app);

// Cap Socket.IO buffer (prevents huge messages)
const io: IOServer = new IOServer(server, {
    cors: { origin: true, credentials: true },
    path: "/socket.io",
    maxHttpBufferSize: 1e5, // ~100 KB
});

io.on("connection", (socket) => {
    socket.on("join-tenant", ({ tenantId }: { tenantId: string }) => {
        console.log("[WS] join-tenant:", tenantId, "socket:", socket.id);
        socket.join(roomFor(tenantId));
    });

    socket.on("join-user", ({ userTenantId }: { userTenantId: string }) => {
        console.log("[WS] join-user:", userTenantId, "socket:", socket.id);
        socket.join(userRoomFor(userTenantId));
    });
});

function roomFor(tenantId: string) {
    return `tenant:${tenantId}`;
}

function userRoomFor(userTenantId: string) {
    return `user:${userTenantId}`;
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
