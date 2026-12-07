import { io, Socket } from "socket.io-client";
import type { DashboardItem } from "@moix197/dashboard";

/** Base of the item events: `secureBroadcast` / `broadcastRealtimeEvent` always send the item id. */
type RealtimeItemPayload = { tenantId?: string; category: string; id: string };

/**
 * Events the realtime server emits to dashboard clients (payloads as the
 * broadcast helpers in `@moix197/helpers` build them). This is the socket's
 * trust boundary: payloads are server JSON, declared here, not validated
 * (validating would change which events update the cache).
 */
export type RealtimeListenEvents = {
    "category:itemCreated": (payload: RealtimeItemPayload & { item: DashboardItem }) => void;
    "category:itemUpdated": (payload: RealtimeItemPayload & { patch: DashboardItem }) => void;
    "category:itemDeleted": (payload: RealtimeItemPayload) => void;
    "scope:refetch": (payload: { tenantId?: string; scope?: string }) => void;
    "category:itemChanged": (
        payload: RealtimeItemPayload & {
            changeType: "created" | "updated" | "deleted";
            timestamp?: string;
        },
    ) => void;
}

/** Emits stay open (any event, any payload), as with socket.io's default map. */
type RealtimeEmitEvents = Record<string, (...args: unknown[]) => void>;

export type RealtimeSocket = Socket<RealtimeListenEvents, RealtimeEmitEvents>;

let socket: RealtimeSocket | null = null;

/**
 * The realtime server drops sockets on ban / membership change (POST
 * /disconnect), and socket.io never auto-reconnects a server-side disconnect.
 * Reconnecting re-runs the authenticated handshake: a member whose role
 * changed gets fresh rooms, a banned or removed user is rejected there
 * (connect_error, which socket.io does not retry), so this cannot loop.
 */
export function shouldReconnectAfterDisconnect(reason: string): boolean {
    return reason === "io server disconnect";
}

/**
 * Shared Socket.io client, or null when NEXT_PUBLIC_REALTIME_DRIVER=none
 * (e.g. serverless deploys without the realtime server). Callers must
 * handle null by skipping live updates.
 */
export function getClientSocket(tenantId?: string): RealtimeSocket | null {
    if (process.env.NEXT_PUBLIC_REALTIME_DRIVER === "none") return null;
    if (socket) return socket;
    const url =
        process.env.NEXT_PUBLIC_REALTIME_WS_URL || "http://127.0.0.1:4001";
    socket = io(url, {
        path: "/socket.io",
        transports: ["websocket"], // avoids long-poll churn
        withCredentials: true, // Send cookies for authentication
        query: {
            tenantId: tenantId || "",
        },
    });
    return socket;
}
