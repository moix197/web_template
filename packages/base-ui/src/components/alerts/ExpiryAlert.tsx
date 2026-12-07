"use client";

import { AlertBanner } from "./AlertBanner";

export interface ExpiryAlertProps {
    item:
        | {
              cancelAt?: Date | string;
              [key: string]: unknown;
          }
        | null
        | undefined;
    itemNameField: string | undefined;
    labels?: {
        prefix?: string;
        suffix?: string;
    };
    className?: string;
}

export function ExpiryAlert({
    item,
    itemNameField,
    labels = {},
    className = "",
}: ExpiryAlertProps) {
    // Don't render if no item or no cancelAt

    if (!item || !item.cancelAt) {
        return null;
    }

    const { prefix = "Your", suffix = "will expire on" } = labels;

    // Get item name from the specified field
    const itemName = item[String(itemNameField)] || "Item";

    // Format cancelAt date
    const expiryDate = new Date(item.cancelAt);
    const formattedDate = expiryDate.toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
    });

    const title = `${prefix} ${itemName} ${suffix} ${formattedDate}`;

    return (
        <AlertBanner
            type="warning"
            icon="⚠️"
            title={title}
            className={className}
        />
    );
}
