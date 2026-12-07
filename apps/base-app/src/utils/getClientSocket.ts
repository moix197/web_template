import { io, Socket } from "socket.io-client";

let socket: Socket | null = null;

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
export function getClientSocket(tenantId?: string): Socket | null {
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
