"use client";
import { useContext, useEffect, useState, useCallback, useRef } from "react";
import { TopBar } from "@moix197/base-ui";
import { UserSessionDataContext } from "@moix197/auth";
import { useTenantData } from "@moix197/workspaces";
import { useDashboardData } from "@moix197/dashboard";
import { AutoSaveStatusProvider } from "@moix197/forms";
import { NavigationProvider } from "@moix197/helpers";
import { useRouter } from "next/navigation";

export default function TenantLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const router = useRouter();
    const { session } = useContext(UserSessionDataContext);
    const { activeTenant } = useTenantData();
    const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);
    const [notifications, setNotifications] = useState<any>(null);

    // Store router in ref for maximum stability
    // useRouter() may return new references, but we want a stable callback
    const routerRef = useRef(router);
    useEffect(() => {
        routerRef.current = router;
    }, [router]);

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

    // Create completely stable prefetch function using ref
    // No dependencies = function never changes = NavigationProvider stable
    // This minimizes impact on RSC caching
    const handlePrefetch = useCallback((href: string) => {
        routerRef.current.prefetch(href);
    }, []); // Empty deps = stable forever

    return (
        <NavigationProvider prefetch={handlePrefetch}>
            <AutoSaveStatusProvider>
                <TopBar
                    userTenantId={userTenantId}
                    activeTenantId={activeTenant?._id}
                    tenantSlug={activeTenant?.slug}
                    notifications={notifications || []}
                />
                <div className="p-2 md:p-6">{children}</div>
            </AutoSaveStatusProvider>
        </NavigationProvider>
    );
}
