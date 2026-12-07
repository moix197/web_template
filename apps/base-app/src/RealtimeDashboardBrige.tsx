"use client";
import { useContext, useEffect } from "react";
import { DashboardDataContext } from "@moix197/base-dashboard";
import { getClientSocket, shouldReconnectAfterDisconnect } from "./utils/getClientSocket";
import type { RealtimeListenEvents } from "./utils/getClientSocket";

type Props = { tenantId?: string | null };
export default function RealtimeDashboardBridge({ tenantId }: Props) {
    const ctx = useContext(DashboardDataContext);

    const updateFrontData = ctx?.updateFrontData;
    const attachItemToFrontData = ctx?.attachItemToFrontData;
    const removeItemFromFrontData = ctx?.removeItemFromFrontData;
    const clearCategoryCache = ctx?.clearCategoryCache;
    const getAllItems = ctx?.getAllItems;

    useEffect(() => {
        if (
            !tenantId ||
            !updateFrontData ||
            !attachItemToFrontData ||
            !removeItemFromFrontData ||
            !clearCategoryCache ||
            !getAllItems
        )
            return;

        // Get socket with tenantId in query params for authentication
        const socket = getClientSocket(tenantId);
        if (!socket) return; // Realtime disabled (NEXT_PUBLIC_REALTIME_DRIVER=none)

        // connect logs (fine, just once per mount)
        const onConnect = () => console.log("[WS] connected:", socket.id);
        const onConnErr = (e: Error) =>
            console.warn("[WS] connect_error:", e?.message || e);
        const onDisconnect = (reason: string) => {
            console.log("[WS] disconnected:", reason);
            if (shouldReconnectAfterDisconnect(reason)) socket.connect();
        };

        socket.off("connect", onConnect);
        socket.off("connect_error", onConnErr);
        socket.off("disconnect", onDisconnect);

        socket.on("connect", onConnect);
        socket.on("connect_error", onConnErr);
        socket.on("disconnect", onDisconnect);

        // Rooms are automatically joined via server authentication middleware
        console.log("[WS] Authenticated connection for tenant:", tenantId);

        const onUpdated: RealtimeListenEvents["category:itemUpdated"] = (p) => {
            console.log("[WS] category:itemUpdated:", p);
            const { category, id, patch } = p;

            // Always call updateFrontData - it handles both main arrays and filtered caches
            // Even if item not in main array, it updates filtered caches and increments cacheVersion

            updateFrontData(category, id, patch, false);
        };

        const onCreated: RealtimeListenEvents["category:itemCreated"] = (p) => {
            console.log("[WS] category:itemCreated:", p);
            const { category, id, item } = p;

            // Always call attachItemToFrontData - handles both main arrays and filtered caches
            attachItemToFrontData(category, id, item, false);
        };

        const onDeleted: RealtimeListenEvents["category:itemDeleted"] = (p) => {
            console.log("[WS] category:itemDeleted:", p);
            const { category, id } = p;

            // Always call removeItemFromFrontData - handles both main arrays and filtered caches
            removeItemFromFrontData(category, id, false);
        };

        const onScopeRefetch: RealtimeListenEvents["scope:refetch"] = (p) => {
            console.log("[WS] scope:refetch:", p);
            const { scope } = p;

            // Clear cache first, then refetch to get updated data with proper permissions
            if (scope) {
                clearCategoryCache(scope);
                getAllItems(scope);
            }
        };

        // NEW: Handle notification-based broadcasts (secure, no data leak)
        const onItemChanged: RealtimeListenEvents["category:itemChanged"] = (p) => {
            console.log("[WS] category:itemChanged:", p);
            const { category, id: itemId, changeType } = p;

            if (changeType === "deleted") {
                // Remove from cache immediately (no refetch needed)
                removeItemFromFrontData(category, itemId, false);
            } else if (changeType === "created" || changeType === "updated") {
                // Clear cache and increment version to trigger refetch
                // All components watching cacheVersion will refetch with their filters
                clearCategoryCache(category);
            }
        };

        // ensure single binding for this handler
        socket.off("category:itemUpdated", onUpdated);
        socket.on("category:itemUpdated", onUpdated);

        socket.off("category:itemCreated", onCreated);
        socket.on("category:itemCreated", onCreated);

        socket.off("category:itemDeleted", onDeleted);
        socket.on("category:itemDeleted", onDeleted);

        socket.off("scope:refetch", onScopeRefetch);
        socket.on("scope:refetch", onScopeRefetch);

        socket.off("category:itemChanged", onItemChanged);
        socket.on("category:itemChanged", onItemChanged);

        return () => {
            socket.off("category:itemUpdated", onUpdated);
            socket.off("category:itemCreated", onCreated);
            socket.off("category:itemDeleted", onDeleted);
            socket.off("scope:refetch", onScopeRefetch);
            socket.off("category:itemChanged", onItemChanged);
            socket.off("connect", onConnect);
            socket.off("connect_error", onConnErr);
            socket.off("disconnect", onDisconnect);
        };
    }, [tenantId, updateFrontData, attachItemToFrontData, removeItemFromFrontData, clearCategoryCache, getAllItems]);

    return null;
}
