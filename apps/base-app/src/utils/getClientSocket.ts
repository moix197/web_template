import { io, Socket } from "socket.io-client";

let socket: Socket | null = null;

export function getClientSocket(tenantId?: string): Socket {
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
