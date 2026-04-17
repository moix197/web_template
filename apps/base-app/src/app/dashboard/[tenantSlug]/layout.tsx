"use client";
import { useContext, useEffect, useState, useCallback, useRef } from "react";
import {
    TopBar,
    CommandPalette,
    CommandPaletteFAB,
    useKeyboardShortcut,
    AlertBanner,
    SolidButton,
} from "@moix197/base-ui";
import { UserSessionDataContext, authSignOut } from "@moix197/auth";
import { useTenantData } from "@moix197/workspaces";
import { useDashboardData, DashboardDataContext } from "@moix197/dashboard";
import { AutoSaveStatusProvider } from "@moix197/forms";
import { NavigationProvider } from "@moix197/helpers";
import { useRouter, useParams } from "next/navigation";
import { PwaInstallBanner } from "@/components/PwaInstallBanner";

export default function TenantLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const router = useRouter();
    const params = useParams();
    const { session } = useContext(UserSessionDataContext);
    const { activeTenant } = useTenantData();
    const dashboardContext = useContext(DashboardDataContext);
    const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);
    const [notifications, setNotifications] = useState<any>(null);
    const [isPaletteOpen, setIsPaletteOpen] = useState(false);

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
            : null,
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

    // Keyboard shortcut for Command Palette (Cmd+K / Ctrl+K)
    useKeyboardShortcut("k", () => setIsPaletteOpen(true));

    // Extract current category and item from URL params
    const currentCategory = params?.category as string;
    const currentItemId = params?.itemId as string;

    // Get current item from dashboard context
    const currentItem =
        currentItemId && currentCategory && dashboardContext?.[currentCategory]
            ? dashboardContext[currentCategory]?.find(
                  (item: any) => item._id === currentItemId,
              )
            : null;

    return (
        <NavigationProvider prefetch={handlePrefetch}>
            <AutoSaveStatusProvider>
                <TopBar
                    userTenantId={userTenantId}
                    activeTenantId={activeTenant?._id}
                    tenantSlug={activeTenant?.slug}
                    notifications={notifications || []}
                    onCommandPaletteOpen={() => setIsPaletteOpen(true)}
                    user={session?.user ? {
                        name: session.user.name,
                        email: session.user.email,
                        image: session.user.image,
                    } : undefined}
                    onUserSettingsClick={() => {
                        if (activeTenant?.slug && userTenantId) {
                            router.push(`/dashboard/${activeTenant.slug}/userTenants/${userTenantId}`);
                        }
                    }}
                    onLogout={() => authSignOut()}
                />

                {/* Frozen Workspace Alert */}
                {activeTenant?.status === "paused" && (
                    <div className="px-4 md:px-6 pt-4">
                        <AlertBanner
                            type="warning"
                            icon="⚠️"
                            title="Workspace Frozen - Read-Only Mode"
                            description={
                                <>
                                    Your free trial has expired. You can{" "}
                                    <strong>view existing data</strong> but
                                    cannot create, edit, or delete anything.
                                </>
                            }
                            action={
                                <SolidButton
                                    onClick={() =>
                                        router.push(
                                            `/dashboard/${activeTenant.slug}/tenants/${activeTenant._id}/subscriptions`,
                                        )
                                    }
                                    className="whitespace-nowrap mt-4  sm:w-auto"
                                >
                                    Upgrade Now
                                </SolidButton>
                            }
                        />
                    </div>
                )}

                <PwaInstallBanner />

                <CommandPalette
                    isOpen={isPaletteOpen}
                    onClose={() => setIsPaletteOpen(false)}
                    currentCategory={currentCategory}
                    currentItem={currentItem}
                    dashboardContext={dashboardContext}
                />
                <CommandPaletteFAB
                    onClick={() => setIsPaletteOpen(true)}
                    isOpen={isPaletteOpen}
                />
                <div className="p-2 md:p-6">{children}</div>
            </AutoSaveStatusProvider>
        </NavigationProvider>
    );
}
