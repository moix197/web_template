"use client";

import { useContext } from "react";
import { AlertBanner, SolidButton } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import { DashboardDataContext } from "../providers/dashboardDataContext";

interface ListLoadErrorProps {
    /** Rows loaded earlier are still on screen: only the refresh failed. */
    hasRows: boolean;
    className?: string;
}

/** Says that a list request failed, and asks again for every list that failed. */
export function ListLoadError({ hasRows, className }: ListLoadErrorProps) {
    const { retryFailedLists } = useContext(DashboardDataContext);
    const { locale } = useLocale();
    const { common } = uiStrings;
    return (
        <AlertBanner
            type="error"
            className={className}
            title={(hasRows ? common.refreshFailed : common.loadFailed)[locale]}
            description={(hasRows ? common.refreshFailedHint : common.loadFailedHint)[locale]}
            action={<SolidButton onClick={retryFailedLists}>{common.retry[locale]}</SolidButton>}
        />
    );
}
