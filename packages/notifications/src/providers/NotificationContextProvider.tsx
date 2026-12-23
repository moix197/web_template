import {
    createContext,
    useState,
    useEffect,
    useCallback,
    useMemo,
    useRef,
    ReactNode,
    useContext,
} from "react";
import { Toaster } from "@moix197/base-ui";

// Define action button for notifications
export interface NotificationAction {
    label: string;
    onClick: () => void;
    primary?: boolean;
}

// Fields callers may pass to `showNotification`; the rest are derived.
interface NotificationInput {
    err?: boolean;
    title?: string;
    message?: string;
    type?: string;
    autoHideDuration?: number;
    actions?: NotificationAction[];
    countdown?: number;
    onCountdownComplete?: () => void;
}

interface NotificationActions {
    showNotification: (result: NotificationInput) => void;
    dismissNotification: (id: number) => void;
}

// Define the shape of each notification
export interface Notification {
    id: number;
    err?: boolean;
    title: string;
    message?: string;
    visible: boolean;
    type: string;
    autoHideDuration: number;
    actions?: NotificationAction[];
    countdown?: number; // Countdown in seconds
    onCountdownComplete?: () => void;
    currentCountdown?: number; // Internal: tracks current countdown value
}

// Split contexts for better performance
const NotificationStateContext = createContext<Notification[]>([]);
const NotificationActionsContext = createContext<NotificationActions | null>(null);

export default function NotificationContainer({
    children,
}: {
    children: ReactNode;
}) {
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const lastId = useRef(0);

    // Function to show a new notification
    const showNotification = useCallback(
        (result: NotificationInput) => {
            const {
                err,
                title,
                message,
                type,
                autoHideDuration = 5000,
                actions,
                countdown,
                onCountdownComplete,
            } = result;
            // A ref, not state: two calls in one handler need different ids
            const id = ++lastId.current;
            const resolvedType = type || (err ? "error" : "success");

            const newNotification: Notification = {
                id,
                title: title || resolvedType,
                message,
                type: resolvedType,
                visible: true,
                autoHideDuration,
                actions,
                countdown,
                onCountdownComplete,
                currentCountdown: countdown, // Initialize current countdown
            };

            setNotifications((prevNotifications) => [
                ...prevNotifications,
                newNotification,
            ]);

            // Start auto-hide timer for this notification (only if no countdown)
            if (!countdown) {
                setTimeout(() => {
                    setNotifications((prevNotifications) =>
                        prevNotifications.map((notification) =>
                            notification.id === id
                                ? { ...notification, visible: false }
                                : notification
                        )
                    );
                }, autoHideDuration);
            }
        },
        []
    );

    // Function to dismiss a notification manually
    const dismissNotification = useCallback((id: number) => {
        setNotifications((prevNotifications) =>
            prevNotifications.map((notification) =>
                notification.id === id
                    ? { ...notification, visible: false }
                    : notification
            )
        );
    }, []);

    // Handle countdown timer
    useEffect(() => {
        // Check if any notification has an active countdown
        const hasActiveCountdown = notifications.some(
            (n) =>
                n.countdown &&
                n.visible &&
                n.currentCountdown !== undefined &&
                n.currentCountdown > 0
        );

        // Don't create interval if no countdowns are active
        if (!hasActiveCountdown) {
            return;
        }

        const interval = setInterval(() => {
            setNotifications((prevNotifications) => {
                let changed = false;
                const updated = prevNotifications.map((notification) => {
                    // Only process if notification has countdown and is still visible
                    if (
                        !notification.countdown ||
                        !notification.visible ||
                        notification.currentCountdown === undefined
                    ) {
                        return notification;
                    }

                    const newCountdown = notification.currentCountdown - 1;

                    // If countdown reaches 0, execute callback
                    if (newCountdown <= 0) {
                        changed = true;
                        if (notification.onCountdownComplete) {
                            notification.onCountdownComplete();
                        }
                        // Hide the notification after callback
                        return { ...notification, visible: false };
                    }

                    // Otherwise, just decrement
                    if (newCountdown !== notification.currentCountdown) {
                        changed = true;
                    }
                    return { ...notification, currentCountdown: newCountdown };
                });

                // Only update state if something actually changed
                return changed ? updated : prevNotifications;
            });
        }, 1000); // Run every second

        return () => clearInterval(interval);
    }, [notifications]);

    // Memoize actions (stable - never changes)
    const actions = useMemo(
        () => ({ showNotification, dismissNotification }),
        [showNotification, dismissNotification]
    );

    return (
        <NotificationActionsContext.Provider value={actions}>
            <NotificationStateContext.Provider value={notifications}>
                <Toaster position="bottom-right" />
                {children}
            </NotificationStateContext.Provider>
        </NotificationActionsContext.Provider>
    );
}

// Hook to get notification state (for display components like NotificationBox)
// Only re-renders when notifications array changes
export function useNotificationState() {
    const context = useContext(NotificationStateContext);
    if (context === undefined) {
        throw new Error(
            "useNotificationState must be used within NotificationContainer"
        );
    }
    return context;
}

// Hook to get notification actions (for components that trigger notifications)
// Never re-renders when notifications change (stable functions)
export function useNotificationActions() {
    const context = useContext(NotificationActionsContext);
    if (!context) {
        throw new Error(
            "useNotificationActions must be used within NotificationContainer"
        );
    }
    return context;
}

// Legacy hook for backward compatibility
// Combines both state and actions
export function useNotifications() {
    const state = useNotificationState();
    const actions = useNotificationActions();
    return {
        notifications: state,
        ...actions,
    };
}

export type { NotificationInput };

export {
    NotificationContainer,
    NotificationStateContext,
    NotificationActionsContext,
};
