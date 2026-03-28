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
            } else if (action.actionType === "backendAction") {
                const params = new URLSearchParams();
                if (activeTenantId) params.set("tenantId", activeTenantId);
                if (action.params) {
                    action.params.forEach((p: { name: string; fromField: string }) => {
                        const val = item?.[p.fromField];
                        if (val) params.set(p.name, String(val));
                    });
                }
                const response = await fetch(`${action.endpoint}?${params.toString()}`);
                result = await response.json();
                if (!result.err && action.responseAction === "openInNewTab" && result.data?.[action.responseField]) {
                    window.open(result.data[action.responseField], "_blank");
                }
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
