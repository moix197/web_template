"use client";
import { useContext, useEffect, useState } from "react";
import { TopBar } from "@moix197/base-ui";
import { UserSessionDataContext } from "@moix197/auth";
import { useTenantData } from "@moix197/workspaces";
import { useDashboardData } from "@moix197/dashboard";
import { AutoSaveStatusProvider } from "@moix197/forms";

export default function TenantLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const { session } = useContext(UserSessionDataContext);
    const { activeTenant } = useTenantData();
    const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);
    const [notifications, setNotifications] = useState<any>(null);

    // Fetch the userTenant record for current user + active tenant
    useDashboardData(
        "userTenants",
        setCurrentUserTenant,
        false,
        session?.user?.id && activeTenant?._id
            ? { userId: session.user.id, tenantId: activeTenant._id }
            : null
    );

    const userTenantId = currentUserTenant?.[0]?._id;

    // Fetch notifications for current userTenant
    // Uses dashboard data context: auto-caching + websocket updates via RealtimeDashboardBridge
    // Always provide a filter (never null) to ensure we fetch from API, not empty main array
    useDashboardData("notifications", setNotifications, false, null, {});

    return (
        <AutoSaveStatusProvider>
            <TopBar
                userTenantId={userTenantId}
                activeTenantId={activeTenant?._id}
                tenantSlug={activeTenant?.slug}
                notifications={notifications || []}
            />
            <div className="p-2 md:p-6">{children}</div>
        </AutoSaveStatusProvider>
    );
}
