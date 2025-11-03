import { Toast, ToastToggle, Button } from "flowbite-react";
import { HiCheck } from "@react-icons/all-files/hi/HiCheck";
import { HiInformationCircle } from "@react-icons/all-files/hi/HiInformationCircle";
import { useEffect } from "react";
import { SolidButton } from "@moix197/base-ui";

const theme = {
    root: {
        base: "flex w-full max-w-xs items-center rounded-lg bg-primary p-4 text-gray-500  dark:bg-primary dark:text-secondary",
        closed: "opacity-0 ease-out -translate-y-20",
    },
    toggle: {
        base: "cursor-pointer self-start -m-1.5 ml-auto h-8 w-8 rounded-lg p-1.5 text-gray-100 bg-gray-100 hover:bg-red-500 hover:text-gray-900  dark:bg-gray-600 dark:text-gray-100 dark:hover:bg-primary dark:hover:text-secondary",
        icon: "h-5 w-5 shrink-0",
    },
};

interface NotificationBoxProps {
    notification: any;
    dismiss: (id: string) => void;
}

function NotificationBox({ notification, dismiss }: NotificationBoxProps) {
    function hideNotification(notificationObj) {
        setTimeout(function () {
            dismiss(notificationObj.id);
        }, 100);
    }

    // Handle Escape key to dismiss notification
    useEffect(() => {
        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === "Escape" && notification.visible) {
                hideNotification(notification);
            }
        };

        window.addEventListener("keydown", handleEscape);
        return () => window.removeEventListener("keydown", handleEscape);
    }, [notification.visible]);

    return (
        <div key={notification.id} className={`z-50 animate-bounce_in`}>
            <Toast
                theme={theme}
                className={`!shadow-black-sm min-w-[350px] flex mb-2 flex-col`}
            >
                <div className="flex items-center w-full">
                    <div
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg animate-heartbeat_stop ${
                            notification.type == "error"
                                ? "!bg-error-strong !text-error"
                                : "bg-success text-success-strong dark: text-success dark:bg-success-strong"
                        } mr-3`}
                    >
                        {notification.type === "error" && (
                            <HiInformationCircle className="font-bold text-secondary" />
                        )}
                        {notification.type === "success" && (
                            <HiCheck className="font-bold text-white" />
                        )}
                    </div>
                    <div className="ml-3 text-sm font-normal flex-1">
                        {notification.title && (
                            <div
                                className={`text-xs font-bold tracking-widest uppercase ${
                                    notification.type == "error"
                                        ? "text-error"
                                        : "!text-success"
                                }`}
                            >
                                <span>{notification.title}</span>
                            </div>
                        )}
                        <div className="whitespace-pre-wrap text-md">
                            {notification.message}
                        </div>
                        {notification.currentCountdown !== undefined &&
                            notification.currentCountdown > 0 && (
                                <div className="text-xs text-gray-400 mt-1">
                                    Redirecting in{" "}
                                    {notification.currentCountdown}s ... (Press
                                    Esc to cancel)
                                </div>
                            )}
                    </div>
                    <ToastToggle
                        onClick={() => hideNotification(notification)}
                    />
                </div>

                {/* Action buttons */}
                {notification.actions && notification.actions.length > 0 && (
                    <div className="flex gap-2 justify-center mt-3 w-full">
                        {notification.actions.map((action, index) => (
                            <SolidButton
                                key={index}
                                size="xs"
                                color={action.primary ? "blue" : "gray"}
                                onClick={() => {
                                    action.onClick();
                                    hideNotification(notification);
                                }}
                            >
                                {action.label}
                            </SolidButton>
                        ))}
                    </div>
                )}
            </Toast>
        </div>
    );
}

export { NotificationBox };
