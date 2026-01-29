"use client";

import { useContext, useState, use } from "react";
import { UserSessionDataContext } from "@moix197/auth";
import { useTenantData } from "@moix197/workspaces";
import { useDashboardData, DashboardWidgets } from "@moix197/dashboard";
import { getHomeConfig, getConfigByCategory } from "@/data/config/configs";
import { TitleLg } from "@moix197/base-ui";

export default function Dashboard({
    params,
}: {
    params: Promise<{ tenantSlug: string }>;
}) {
    const { tenantSlug } = use(params);

    const { session } = useContext(UserSessionDataContext);
    const { activeTenant } = useTenantData();
    const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);

    // Get current user's tenant membership
    useDashboardData(
        "userTenants",
        setCurrentUserTenant,
        false,
        null,
        session?.user?.id && activeTenant?._id
            ? { userId: session.user.id, tenantId: activeTenant._id }
            : null
    );

    const userRole = currentUserTenant?.[0]?.role;
    const industry = activeTenant?.industry;

    // Get home page config for this industry
    const homeConfig = getHomeConfig(industry);
    const widgets = homeConfig?.dashboardWidgets?.[userRole] || [];

    // Get full config for passing to widgets (needed for QuickMenu)
    const config = getConfigByCategory(industry);

    // Show loading or no config message if needed
    if (!session?.user?.id || !activeTenant) {
        return (
            <div className="p-6">
                <TitleLg>Loading...</TitleLg>
            </div>
        );
    }

    if (widgets.length === 0) {
        return (
            <div className="p-6">
                <TitleLg>Welcome to the Dashboard</TitleLg>
                <p className="mt-4 text-gray-600 dark:text-gray-400">
                    Select an option from the sidebar to get started.
                </p>
            </div>
        );
    }

    return (
        <div className="p-1">
            <TitleLg className="mb-8">Dashboard</TitleLg>

            <DashboardWidgets
                widgets={widgets}
                userTenantId={currentUserTenant?.[0]?._id}
                tenantSlug={tenantSlug}
                config={config}
            />
        </div>
    );
}
