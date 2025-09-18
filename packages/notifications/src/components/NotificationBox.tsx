import { Toast, ToastToggle } from "flowbite-react";
import { HiCheck } from "@react-icons/all-files/hi/HiCheck";
import { HiInformationCircle } from "@react-icons/all-files/hi/HiInformationCircle";

const theme = {
    root: {
        base: "flex w-full max-w-xs items-center rounded-lg bg-primary p-4 text-gray-500  dark:bg-gray-900 dark:text-white",
        closed: "opacity-0 ease-out -translate-y-20",
    },
    toggle: {
        base: "cursor-pointer self-start -m-1.5 ml-auto h-8 w-8 rounded-lg p-1.5 text-gray-100 bg-gray-100 hover:bg-red-500 hover:text-gray-900  dark:bg-gray-600 dark:text-gray-100 dark:hover:bg-gray-800 dark:hover:text-white",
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

    return (
        <div key={notification.id} className={`z-50 animate-bounce_in`}>
            <Toast
                theme={theme}
                className={`!shadow-black-sm min-w-[350px] flex mb-2`}
            >
                <div
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg animate-heartbeat_stop ${
                        notification.type == "error"
                            ? "!bg-error-strong !text-error"
                            : "!bg-success !text-successStrong"
                    } mr-3`}
                >
                    {notification.type === "error" && (
                        <HiInformationCircle className="font-bold text-primary" />
                    )}
                    {notification.type === "success" && (
                        <HiCheck className="font-bold text-primary" />
                    )}
                </div>
                <div className="ml-3 text-sm font-normal">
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
                </div>
                <ToastToggle onClick={() => hideNotification(notification)} />
            </Toast>
        </div>
    );
}

export { NotificationBox };
