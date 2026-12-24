import { useCallback, useContext, useState } from "react";
import { DashboardDataContext, useDashboardData } from "@moix197/dashboard";
import type { TopBar } from "@moix197/base-ui";

/** Notification rows as the top bar lists them (the fetched `notifications` category). */
type Notifications = NonNullable<React.ComponentProps<typeof TopBar>["notifications"]>;

const CATEGORY = "notifications";

/**
 * The person's own notifications, for the bell. `setRead` shows a change at
 * once, so the bell does not depend on the live-updates server: `true` when a
 * save starts, `false` when it failed. `remove` takes a deleted one off the list.
 */
export function useOwnNotifications() {
    const { updateFrontData, clearCategoryCache, removeItemFromFrontData } = useContext(DashboardDataContext);
    const [notifications, setNotifications] = useState<Notifications | null>(null);

    // Always a filter (never null), so the list is fetched and not taken from an empty main array
    useDashboardData(CATEGORY, setNotifications, false, null, {});

    const setRead = useCallback(
        (ids: readonly string[], read: boolean) => {
            setNotifications((rows) => rows && rows.map((row) => (ids.includes(row._id) ? { ...row, read } : row)));
            if (read) ids.forEach((id) => updateFrontData(CATEGORY, id, { read }, false));
            // Some of them may be saved: ask the server. What is set above stays if it does not answer.
            else clearCategoryCache(CATEGORY);
        },
        [updateFrontData, clearCategoryCache],
    );

    const remove = useCallback(
        (id: string) => {
            setNotifications((rows) => rows && rows.filter((row) => row._id !== id));
            removeItemFromFrontData(CATEGORY, id, false);
        },
        [removeItemFromFrontData],
    );

    return { notifications: notifications ?? [], setRead, remove };
}
