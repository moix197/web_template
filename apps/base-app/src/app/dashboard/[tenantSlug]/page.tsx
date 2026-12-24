"use client";

import { useContext, use } from "react";
import { useTenantData } from "@moix197/workspaces";
import { DashboardDataContext, DashboardWidgets } from "@moix197/dashboard";
import { getHomeConfig, getConfigByCategory } from "@/data/config/configs";
import {
    TitleLg,
    ListSkeleton,
    CategoryPageHeader,
} from "@moix197/base-ui";
import { BsBarChartFill } from "@react-icons/all-files/bs/BsBarChartFill";
import { uiStrings, useLocale } from "@moix197/i18n";

export default function Dashboard({
    params,
}: {
    params: Promise<{ tenantSlug: string }>;
}) {
    const { tenantSlug } = use(params);
    const { locale } = useLocale();

    const { activeTenant } = useTenantData();
    const { activeUserTenant } = useContext(DashboardDataContext);

    const userRole = activeUserTenant?.role;
    const industry = activeTenant?.industry;

    // Get home page config for this industry
    const homeConfig = getHomeConfig(industry);
    // String(): same key as indexing with the role (`undefined` -> "undefined").
    const widgets = homeConfig?.dashboardWidgets?.[String(userRole)] || [];

    // Get full config for passing to widgets (needed for QuickMenu)
    const config = getConfigByCategory(industry);

    // Show loading while session or tenant not ready
    if (!activeTenant) {
        return (
            <div className="p-6">
                <TitleLg>Loading...</TitleLg>
            </div>
        );
    }

    // Show skeleton while userTenant is still loading from context
    if (!activeUserTenant) {
        return (
            <div>
                <ListSkeleton />
            </div>
        );
    }

    if (widgets.length === 0) {
        return (
            <div className="p-6">
                <TitleLg as="h1">{uiStrings.nav.welcomeToDashboard[locale]}</TitleLg>
                <p className="mt-4 text-gray-600 dark:text-gray-400">
                    {uiStrings.nav.selectOptionFromSidebar[locale]}
                </p>
            </div>
        );
    }

    return (
        <div>
            <CategoryPageHeader
                icon={BsBarChartFill}
                title={uiStrings.nav.dashboard[locale]}
            ></CategoryPageHeader>

            <DashboardWidgets
                widgets={widgets}
                userTenantId={activeUserTenant?._id}
                tenantSlug={tenantSlug}
                config={config}
            />
        </div>
    );
}
