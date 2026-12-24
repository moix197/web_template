import { useEffect, useId, useRef } from "react";
import { toast } from "@moix197/base-ui";
import {
    useNotificationState,
    useNotificationActions,
    type Notification,
    type NotificationAction,
} from "../providers/NotificationContextProvider";

/** Title (unless it only repeats the type) and the seconds left, if counting down. */
function describeNotification({ title, type, currentCountdown }: Notification): string | undefined {
    const lines = [
        title !== type ? title : undefined,
        currentCountdown ? `Redirecting in ${currentCountdown}s...` : undefined,
    ].filter(Boolean);
    return lines.length > 0 ? lines.join("\n") : undefined;
}

export function useSonnerNotifications() {
    const notifications = useNotificationState();
    const { dismissNotification } = useNotificationActions();
    const containerId = useId();
    // Description last displayed, per open toast
    const shown = useRef(new Map<number, string | undefined>());

    // Sonner keeps open toasts for the next toaster, where nothing would close a counting one
    useEffect(() => {
        const open = shown.current;
        return () => {
            open.forEach((_, id) => toast.dismiss(`${containerId}-${id}`));
            open.clear();
        };
    }, [containerId]);

    useEffect(() => {
        const toButton = (id: number, action: NotificationAction | undefined) =>
            action && {
                label: action.label,
                onClick: () => {
                    action.onClick();
                    dismissNotification(id);
                },
            };

        notifications.forEach((notification) => {
            const { id, visible, countdown } = notification;
            const toastId = `${containerId}-${id}`;

            if (!visible) {
                // Other toasts time out on their own, later while hovered
                if (countdown && shown.current.has(id)) toast.dismiss(toastId);
                shown.current.delete(id);
                return;
            }

            const description = describeNotification(notification);
            if (shown.current.has(id) && shown.current.get(id) === description) return;
            shown.current.set(id, description);

            const toastFn = notification.type === "error" ? toast.error : toast.success;
            // The same id updates an open toast instead of adding one
            toastFn(notification.message, {
                id: toastId,
                description,
                // Closing dismisses the notification, which cancels its countdown
                duration: countdown ? Infinity : notification.autoHideDuration,
                action: toButton(id, notification.actions?.[0]),
                cancel: toButton(id, notification.actions?.[1]),
                onDismiss: () => dismissNotification(id),
                onAutoClose: () => dismissNotification(id),
            });
        });
    }, [notifications, dismissNotification, containerId]);
}
