"use client";

import { uiStrings, useLocale } from "@moix197/i18n";
import { AlertBanner } from "./AlertBanner";
import { SolidButton } from "../buttons/GeneralButtons";

export interface ScheduledItemAlertProps<TSession = unknown> {
    item:
        | {
              scheduledActivationDate?: Date | string;
              [key: string]: unknown;
          }
        | null
        | undefined;
    itemNameField: string | undefined;
    priceField?: string;
    checkoutSession?: TSession;
    onCompletePayment?: (session: TSession) => void;
    labels?: {
        title?: string;
        prefix?: string;
        suffix?: string;
        buttonLabel?: string;
    };
    className?: string;
}

export function ScheduledItemAlert<TSession = unknown>({
    item,
    itemNameField,
    priceField,
    checkoutSession,
    onCompletePayment,
    labels = {},
    className = "",
}: ScheduledItemAlertProps<TSession>) {
    const { locale } = useLocale();
    const texts = uiStrings.planPicker;

    // Don't render if no item or no scheduledActivationDate
    if (!item || !item.scheduledActivationDate) {
        return null;
    }

    const {
        title = texts.scheduledTitle[locale],
        prefix = "",
        suffix = texts.activatesOn[locale],
        buttonLabel = texts.completePayment[locale],
    } = labels;

    // Get item name from the specified field
    const itemName = item[String(itemNameField)] || texts.item[locale];

    // Format scheduled date
    const activationDate = new Date(item.scheduledActivationDate);
    const formattedDate = activationDate.toLocaleDateString(locale, {
        year: "numeric",
        month: "long",
        day: "numeric",
    });

    // Build description
    const descriptionText = prefix
        ? `${prefix} ${itemName} ${suffix} ${formattedDate}`
        : `${itemName} ${suffix} ${formattedDate}`;

    // Determine if we need to show payment button
    const needsPayment =
        priceField &&
        Number(item[priceField]) > 0 &&
        checkoutSession &&
        onCompletePayment;

    // Create action button if needed
    const actionButton = needsPayment ? (
        <SolidButton
            onClick={() => onCompletePayment(checkoutSession)}
            size="sm"
        >
            {buttonLabel}
        </SolidButton>
    ) : undefined;

    return (
        <AlertBanner
            type="success"
            icon="📅"
            title={title}
            description={descriptionText}
            action={actionButton}
            className={className}
        />
    );
}
