"use client";

import { useState } from "react";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import { readProperty, readPropertyStrict } from "@moix197/helpers";
import type { CustomActionDef, DataRecord, IdLike } from "@moix197/helpers";
import type { ResolvedCustomAction } from "../types/customActions";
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

    async function handleAction(item: DataRecord & { _id?: IdLike }, action: CustomActionDef | ResolvedCustomAction): Promise<void> {
        const itemId = item._id;
        const loadingKey = String(itemId);
        setLoadingItems(prev => ({ ...prev, [loadingKey]: true }));
        try {
            let result: unknown;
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
                const body: unknown = await response.json();
                result = body;
                const responseField = action.responseField;
                // Strict read: a null body throws here, as before.
                if (!readPropertyStrict(body, "err") && action.responseAction === "openInNewTab" && responseField !== undefined) {
                    const target = readProperty(readProperty(body, "data"), responseField);
                    if (target) window.open(String(target), "_blank");
                }
            }
            if (result) showNotification(notificationFromResponse(result));
        } catch {
            showNotification({ err: true, message: "Error performing action" });
        } finally {
            setLoadingItems(prev => ({ ...prev, [loadingKey]: false }));
        }
    }

    return { handleAction, loadingItems };
}
