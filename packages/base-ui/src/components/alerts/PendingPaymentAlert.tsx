"use client";

import { AlertBanner } from "./AlertBanner";

export interface PendingPaymentAlertProps {
    pendingSubscriptions?: readonly unknown[] | null;
    className?: string;
}

export function PendingPaymentAlert({
    pendingSubscriptions,
    className = "",
}: PendingPaymentAlertProps) {
    // Don't render if no pending subscriptions
    if (!pendingSubscriptions || pendingSubscriptions.length === 0) {
        return null;
    }

    const count = pendingSubscriptions.length;
    const title =
        count === 1 ? "Payment Pending" : `${count} Payments Processing`;

    const description = `Please complete the payment or it will be discarded in 30 minutes.\n\nNotice that it takes a few minutes for the payment provider to process the payment after you have already completed it.`;

    return (
        <AlertBanner
            type="info"
            title={title}
            description={description}
            className={`whitespace-pre-wrap ${className}`}
        />
    );
}
