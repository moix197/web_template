import { io, Socket } from "socket.io-client";

let socket: Socket | null = null;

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
