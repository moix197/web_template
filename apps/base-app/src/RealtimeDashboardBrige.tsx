"use client";
import { useContext, useEffect } from "react";
import { DashboardDataContext } from "@moix197/base-dashboard";
import { getClientSocket } from "./utils/getClientSocket";

type Props = { tenantId?: string | null; userTenantId?: string | null };
export default function RealtimeDashboardBridge({
    tenantId,
    userTenantId,
}: Props) {
    const ctx = useContext(DashboardDataContext);

    useEffect(() => {
        if (!ctx) return;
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

        // Join user-specific room if userTenantId is provided
        console.log("userTenantId", userTenantId);
        if (userTenantId) {
            console.log("[WS] joining user room:", userTenantId);
            socket.emit("join-user", { userTenantId });
        }

        const onUpdated = (p: any) => {
            console.log("[WS] category:itemUpdated:", p);
            const { category, id, patch } = p;

            // Always call updateFrontData - it handles both main arrays and filtered caches
            // Even if item not in main array, it updates filtered caches and increments cacheVersion

            ctx.updateFrontData(category, id, patch, false);
        };

        const onCreated = (p: any) => {
            console.log("[WS] category:itemCreated:", p);
            const { category, id, item } = p;

            // Always call attachItemToFrontData - handles both main arrays and filtered caches
            ctx.attachItemToFrontData(category, id, item, false);
        };

        const onDeleted = (p: any) => {
            console.log("[WS] category:itemDeleted:", p);
            const { category, id } = p;

            console.log("``````````````````````````````````````````````");
            console.log("id", id);
            console.log("category", category);
            console.log("``````````````````````````````````````````````");

            // Always call removeItemFromFrontData - handles both main arrays and filtered caches
            ctx.removeItemFromFrontData?.(category, id, false);
        };

        // ensure single binding for this handler
        socket.off("category:itemUpdated", onUpdated);
        socket.on("category:itemUpdated", onUpdated);

        socket.off("category:itemCreated", onCreated);
        socket.on("category:itemCreated", onCreated);

        socket.off("category:itemDeleted", onDeleted);
        socket.on("category:itemDeleted", onDeleted);

        return () => {
            socket.off("category:itemUpdated", onUpdated);
            socket.off("category:itemCreated", onCreated);
            socket.off("category:itemDeleted", onDeleted);
            socket.off("connect", onConnect);
            socket.off("connect_error", onConnErr);
            socket.off("disconnect", onDisconnect);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tenantId, userTenantId]);

    return null;
}
