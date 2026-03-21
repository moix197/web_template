"use client";

import { useState } from "react";
import { useNotificationActions } from "@moix197/notifications";
import { postCall } from "../utils/helpers";

export function useCustomActionHandler({
    activeTenantId,
    category,
}: {
    activeTenantId: string;
    category: string;
}) {
    const [loadingItems, setLoadingItems] = useState<Record<string, boolean>>({});
    const { showNotification } = useNotificationActions();

    async function handleAction(item: any, action: any): Promise<void> {
        const itemId = item._id;
        setLoadingItems(prev => ({ ...prev, [itemId]: true }));
        try {
            let result;
            if (action.actionType === "updateField") {
                result = await postCall("/api/update", {
                    data: { ...item, [action.field]: action.value },
                    category,
                    id: itemId,
                    activeTenant: { _id: activeTenantId },
                });
            } else if (action.actionType === "delete") {
                result = await postCall("/api/delete", {
                    category,
                    id: itemId,
                    activeTenant: { _id: activeTenantId },
                });
            }
            if (result) showNotification(result);
        } catch {
            showNotification({ err: true, message: "Error performing action" });
        } finally {
            setLoadingItems(prev => ({ ...prev, [itemId]: false }));
        }
    }

    return { handleAction, loadingItems };
}
