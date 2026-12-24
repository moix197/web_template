"use client";

import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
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
    const { locale } = useLocale();
    const texts = uiStrings.planPicker;

    // Don't render if no item or no cancelAt

    if (!item || !item.cancelAt) {
        return null;
    }

    // Get item name from the specified field
    const itemName = item[String(itemNameField)] || texts.item[locale];

    // Format cancelAt date
    const expiryDate = new Date(item.cancelAt);
    const formattedDate = expiryDate.toLocaleDateString(locale, {
        year: "numeric",
        month: "long",
        day: "numeric",
    });

    const { prefix, suffix } = labels;
    const title =
        prefix || suffix
            ? [prefix, itemName, suffix, formattedDate].filter(Boolean).join(" ")
            : interpolate(texts.expires[locale], { plan: itemName, date: formattedDate });

    return (
        <AlertBanner
            type="warning"
            icon="⚠️"
            title={title}
            className={className}
        />
    );
}
