"use client";

import { AlertBanner } from "./AlertBanner";
import { SolidButton } from "../buttons/GeneralButtons";

export interface ScheduledItemAlertProps {
    item:
        | {
              scheduledActivationDate?: Date | string;
              [key: string]: any;
          }
        | null
        | undefined;
    itemNameField: string;
    priceField?: string;
    checkoutSession?: any;
    onCompletePayment?: (session: any) => void;
    labels?: {
        title?: string;
        prefix?: string;
        suffix?: string;
        buttonLabel?: string;
    };
    className?: string;
}

export function ScheduledItemAlert({
    item,
    itemNameField,
    priceField,
    checkoutSession,
    onCompletePayment,
    labels = {},
    className = "",
}: ScheduledItemAlertProps) {
    // Don't render if no item or no scheduledActivationDate
    if (!item || !item.scheduledActivationDate) {
        return null;
    }

    const {
        title = "Scheduled Change",
        prefix = "",
        suffix = "will activate on",
        buttonLabel = "Complete Payment",
    } = labels;

    // Get item name from the specified field
    const itemName = item[itemNameField] || "Item";

    // Format scheduled date
    const activationDate = new Date(item.scheduledActivationDate);
    const formattedDate = activationDate.toLocaleDateString(undefined, {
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
        item[priceField] > 0 &&
        checkoutSession &&
        onCompletePayment;

    // Create action button if needed
    const actionButton = needsPayment ? (
        <SolidButton
            onClick={() => onCompletePayment!(checkoutSession)}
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
