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
import {
    useDashboardData,
    DashboardDataContext,
    useCategoryStatus,
} from "@moix197/dashboard";
import { AutoSaveStatusProvider } from "@moix197/forms";
import { NavigationProvider } from "@moix197/helpers";
import { LocaleProvider, useLocale } from "@moix197/i18n";
import { useRouter, useParams } from "next/navigation";
import { PwaInstallBanner } from "@/components/PwaInstallBanner";
import { WorkspaceLoadErrorAlert } from "@/components/WorkspaceLoadErrorAlert";

export default function TenantLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const { session } = useContext(UserSessionDataContext);
    const userId = session?.user?.id ?? "";

    return (
        <LocaleProvider userId={userId}>
            <TenantLayoutInner>{children}</TenantLayoutInner>
        </LocaleProvider>
    );
}

/**
 * Inner layout component rendered inside LocaleProvider so that `useLocale()`
 * can read from the context. Bridges `locale` and `setLocale` down to TopBar
 * as plain props — TopBar itself has no context import.
 */
function TenantLayoutInner({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const params = useParams();
    const { session } = useContext(UserSessionDataContext);
    const { activeTenant } = useTenantData();
    const dashboardContext = useContext(DashboardDataContext);
    const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);
    const [notifications, setNotifications] = useState<any>(null);
    const [isPaletteOpen, setIsPaletteOpen] = useState(false);
    const { locale, setLocale } = useLocale();

    // Store router in ref for maximum stability
    // useRouter() may return new references, but we want a stable callback
    const routerRef = useRef(router);
    useEffect(() => {
        routerRef.current = router;
    }, [router]);

    // Shared filter for both the data fetch and the status read. Extracted
    // into a single local so the two call sites cannot drift apart — a key
    // mismatch would leave phase at `idle` forever. Loading / idle /
    // invalidated intentionally fall through to the existing null-pass-through
    // render (TopBar receives undefined userTenantId briefly) because the
    // parent dashboard layout already gates children behind its own skeleton
    // during that window. Only the error phase needs an explicit branch —
    // otherwise a failed fetch would leave the TopBar partial and silent
    // forever.
    const userTenantFilter =
        session?.user?.id && activeTenant?._id
            ? { userId: session.user.id, tenantId: activeTenant._id }
            : null;

    // Fetch the userTenant record for current user + active tenant
    useDashboardData(
        "userTenants",
        setCurrentUserTenant,
        false,
        userTenantFilter,
    );

    const userTenantsStatus = useCategoryStatus("userTenants", userTenantFilter);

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

    // Surface userTenants fetch errors instead of leaving the TopBar in a
    // partial state (undefined userTenantId) with no feedback. Non-redirect
    // fallback — the user stays on the same URL so a refresh can retry.
    if (userTenantsStatus.phase === "error") {
        return (
            <div className="p-2 md:p-6">
                <WorkspaceLoadErrorAlert error={userTenantsStatus.error} />
            </div>
        );
    }

    // Extract current category and item from URL params
    const currentCategory = params?.category as string;
    const currentItemId = params?.itemId as string;

    // Get current item from the typed cache API. Using `getCachedData`
    // rather than a dynamic `dashboardContext[currentCategory]` index read
    // so this consumer no longer depends on the context's string index
    // signature (the signature type is `unknown`, which correctly forces
    // narrowing — we narrow via `Array.isArray` below).
    const cachedCategoryItems =
        currentCategory && dashboardContext
            ? dashboardContext.getCachedData(currentCategory)
            : null;
    const currentItem =
        currentItemId && Array.isArray(cachedCategoryItems)
            ? cachedCategoryItems.find(
                  (item: any) => item?._id === currentItemId,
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
                        if (activeTenant?.slug) {
                            router.push(`/dashboard/${activeTenant.slug}/settings/preferences`);
                        }
                    }}
                    onLogout={() => authSignOut()}
                    locale={locale}
                    onLocaleChange={setLocale}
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
                                    className="whitespace-nowrap"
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
