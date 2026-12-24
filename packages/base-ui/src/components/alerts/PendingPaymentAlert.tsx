"use client";

import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import { AlertBanner } from "./AlertBanner";

export interface PendingPaymentAlertProps {
    pendingSubscriptions?: readonly unknown[] | null;
    className?: string;
}

export function PendingPaymentAlert({
    pendingSubscriptions,
    className = "",
}: PendingPaymentAlertProps) {
    const { locale } = useLocale();
    const texts = uiStrings.planPicker;

    // Don't render if no pending subscriptions
    if (!pendingSubscriptions || pendingSubscriptions.length === 0) {
        return null;
    }

    const count = pendingSubscriptions.length;
    const title =
        count === 1
            ? texts.pendingOne[locale]
            : interpolate(texts.pendingMany[locale], { count });

    return (
        <AlertBanner
            type="info"
            title={title}
            description={texts.pendingNote[locale]}
            className={`whitespace-pre-wrap ${className}`}
        />
    );
}
