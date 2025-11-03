"use client";

import {
    useNotificationState,
    useNotificationActions,
} from "../providers/NotificationContextProvider";
import { NotificationBox } from "./NotificationBox";

function Notification() {
    const notifications = useNotificationState();
    const { dismissNotification } = useNotificationActions();

    return (
        <div className="fixed flex flex-col bottom-4 right-4 z-[999]">
            {notifications
                .filter((notification: any) => notification.visible) // Only show visible notifications
                .map((notification: any, index: number) => {
                    return (
                        <NotificationBox
                            key={`${notification.id}_${index}`}
                            notification={notification}
                            dismiss={dismissNotification}
                        ></NotificationBox>
                    );
                })}
        </div>
    );
}

export { Notification };
