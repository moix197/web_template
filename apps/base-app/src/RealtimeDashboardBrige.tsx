"use client";
import { useContext, useEffect } from "react";
import { DashboardDataContext } from "@moix197/base-dashboard";
import { getClientSocket } from "./utils/getClientSocket";

type Props = { tenantId?: string | null };
export default function RealtimeDashboardBridge({ tenantId }: Props) {
    const ctx = useContext(DashboardDataContext);
    if (!ctx) return null;
    useEffect(() => {
        if (!tenantId) return;

        const socket = getClientSocket();

        // connect logs (fine, just once per mount)
        const onConnect = () => console.log("[WS] connected:", socket.id);
        const onConnErr = (e: any) =>
            console.warn("[WS] connect_error:", e?.message || e);
        const onDisconnect = (r: any) => console.log("[WS] disconnected:", r);

        socket.off("connect", onConnect);
        socket.off("connect_error", onConnErr);
        socket.off("disconnect", onDisconnect);

        socket.on("connect", onConnect);
        socket.on("connect_error", onConnErr);
        socket.on("disconnect", onDisconnect);

        console.log("[WS] joining tenant room:", tenantId);
        socket.emit("join-tenant", { tenantId });

        const onUpdated = (p: any) => {
            console.log("[WS] category:itemUpdated:", p);
            const { category, id, patch } = p;

            const list = (ctx as any)?.[category];
            if (!Array.isArray(list)) {
                // fetch once if not loaded is fine
                ctx.getAllItems?.(category);
                return;
            }
            // local merge only; do NOT call your write API here
            ctx.updateFrontData(category, id, patch, false);
        };

        const onCreated = (p: any) => {
            console.log("[WS] category:itemCreated:", p);
            const { category, id, item } = p;

            const list = (ctx as any)?.[category];
            if (!Array.isArray(list)) {
                // fetch once if not loaded is fine
                ctx.getAllItems?.(category);
                return;
            }
            // local add only; do NOT call your write API here
            ctx.attachItemToFrontData(category, id, item, false);
        };

        // ensure single binding for this handler
        socket.off("category:itemUpdated", onUpdated);
        socket.on("category:itemUpdated", onUpdated);

        socket.off("category:itemCreated", onCreated);
        socket.on("category:itemCreated", onCreated);

        return () => {
            socket.off("category:itemUpdated", onUpdated);
            socket.off("category:itemCreated", onCreated);
            socket.off("connect", onConnect);
            socket.off("connect_error", onConnErr);
            socket.off("disconnect", onDisconnect);
        };
    }, [tenantId, ctx]);

    return null;
}
