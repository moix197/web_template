import { useEffect, useRef } from "react";
import { toast } from "@moix197/base-ui";
import {
    useNotificationState,
    useNotificationActions,
} from "../providers/NotificationContextProvider";

export function useSonnerNotifications() {
    const notifications = useNotificationState();
    const { dismissNotification } = useNotificationActions();
    const renderedIds = useRef(new Set<number>());

    useEffect(() => {
        notifications.forEach((notification) => {
            // Skip if not visible or already rendered
            if (!notification.visible || renderedIds.current.has(notification.id)) {
                return;
            }

            // Mark as rendered
            renderedIds.current.add(notification.id);

            // Determine toast type
            const toastFn = notification.type === "error" ? toast.error : toast.success;

            // Build description (including countdown if present)
            let description = notification.title !== notification.type ? notification.title : undefined;

            if (notification.currentCountdown !== undefined && notification.currentCountdown > 0) {
                const countdownText = `Redirecting in ${notification.currentCountdown}s... (Press Esc to cancel)`;
                description = description ? `${description}\n${countdownText}` : countdownText;
            }

            const firstAction = notification.actions?.[0];

            // Show toast with Sonner
            toastFn(notification.message, {
                description,
                duration: notification.autoHideDuration,
                action: firstAction
                    ? {
                          label: firstAction.label,
                          onClick: () => {
                              firstAction.onClick();
                              dismissNotification(notification.id);
                          },
                      }
                    : undefined,
                onDismiss: () => {
                    dismissNotification(notification.id);
                    // Clean up rendered IDs when dismissed
                    renderedIds.current.delete(notification.id);
                },
                onAutoClose: () => {
                    dismissNotification(notification.id);
                    // Clean up rendered IDs when auto-closed
                    renderedIds.current.delete(notification.id);
                },
            });
        });
    }, [notifications, dismissNotification]);
}
