/// <reference path="../types/hostApp.d.ts" />
import RealtimeDashboardBridge from "@/RealtimeDashboardBrige";
import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { setUserLastTenantSlug, ConfigState } from "@moix197/helpers";

const TenantDataContext = createContext<any>(null);

function TenantDataContainer({
    children,
    configByTenant,
    activeTenantSlug, // slug in the URL (source of truth)
    DataHandlerContainer,
    userId,
    configState = { status: "idle" },
    userTenants = [], // Tenants from DashboardContext (single source of truth)
}: {
    children: React.ReactNode;
    configByTenant: Record<string, any>;
    activeTenantSlug: string;
    userId?: string;
    configState?: ConfigState;
    userTenants?: any[];
    DataHandlerContainer: React.ComponentType<{
        config: any;
        children: React.ReactNode;
        scopeKey?: string;
        activeTenantId?: string;
        activeTenant?: any;
        userId?: string;
        onTenantsReady?: (tenants: any, scopeKey?: string) => void;
    }>;
}) {
    // Start empty; will be populated once tenants arrive from Dashboard
    const [activeTenantIndustry, setActiveTenantIndustry] =
        useState<string>("");
    const [activeTenant, setActiveTenant] = useState<any>(null);
    // Store tenants list for immediate lookups on tenant switch
    const [tenantsList, setTenantsList] = useState<any[]>([]);

    // Effect: Use userTenants from DashboardContext (single source of truth)
    // This runs when DashboardContext passes fresh tenant data
    useEffect(() => {
        if (!activeTenantSlug || userTenants.length === 0) return;

        const match = userTenants.find(
            (t: any) => String(t?.slug) === String(activeTenantSlug),
        );

        // Set activeTenant if:
        // 1. We found a match AND
        // 2. Either activeTenant is null (first tenant case) OR its slug doesn't match
        //    OR the tenant data has changed (e.g., status changed from paused to active)
        if (match && (!activeTenant || activeTenant.slug !== activeTenantSlug || activeTenant.status !== match.status)) {
            setActiveTenant(match);
            setTenantsList(userTenants);
            const nextIndustry = match.industry || "";
            if (nextIndustry !== activeTenantIndustry) {
                setActiveTenantIndustry(nextIndustry);
            }
            if (userId) {
                setUserLastTenantSlug(userId, match.slug);
            }
            console.log("Set activeTenant from userTenants prop:", match.slug);
        }
    }, [activeTenantSlug, userTenants, activeTenant, activeTenantIndustry, userId]);

    // Receive tenants list ONCE per scopeKey from Dashboard and resolve industry via slug
    const handleTenantsReady = useCallback(
        (tenants: any[]) => {
            if (!Array.isArray(tenants)) return;

            // Store tenants list for later lookups (tenant switching)
            setTenantsList(tenants);

            const matchBySlug = tenants.find(
                (t: any) => String(t?.slug) === String(activeTenantSlug),
            );
            setActiveTenant(matchBySlug || null);
            const nextIndustry: string = matchBySlug?.industry || "";

            if (nextIndustry && nextIndustry !== activeTenantIndustry) {
                setActiveTenantIndustry(nextIndustry);
            }

            // Save the active tenant slug to user-specific localStorage when loaded
            if (matchBySlug?.slug && userId) {
                setUserLastTenantSlug(userId, matchBySlug.slug);
            }
            console.log("finish handleTenantsReady");
        },
        [activeTenantSlug, activeTenantIndustry, userId],
    );

    // When activeTenantSlug changes, immediately find and set the correct tenant
    // This handles tenant switching where we need immediate update from cached list
    useEffect(() => {
        if (!activeTenantSlug || tenantsList.length === 0) return;

        // If current activeTenant doesn't match, look up the correct one
        if (!activeTenant || activeTenant.slug !== activeTenantSlug) {
            const matchBySlug = tenantsList.find(
                (t: any) => String(t?.slug) === String(activeTenantSlug),
            );
            if (matchBySlug) {
                setActiveTenant(matchBySlug);
                // Also update industry if needed
                const nextIndustry = matchBySlug.industry || "";
                if (nextIndustry !== activeTenantIndustry) {
                    setActiveTenantIndustry(nextIndustry);
                }
                // Save to localStorage
                if (userId) {
                    setUserLastTenantSlug(userId, matchBySlug.slug);
                }
            }
        }
    }, [activeTenantSlug, tenantsList, activeTenant, activeTenantIndustry, userId]);

    const selectedConfig = useMemo(() => {
        const common = configByTenant?.common?.categories || [];
        const byIndustry =
            activeTenantIndustry &&
            configByTenant[activeTenantIndustry]?.categories
                ? configByTenant[activeTenantIndustry].categories
                : [];
        return { categories: [...common, ...byIndustry] };
    }, [configByTenant, activeTenantIndustry]);

    return (
        <TenantDataContext.Provider
            value={{
                activeTenantIndustry,
                setActiveTenantIndustry,
                activeTenant,
                activeTenantSlug,
                configState,
            }}
        >
            {selectedConfig ? (
                <DataHandlerContainer
                    activeTenantId={activeTenant?._id || ""}
                    activeTenant={activeTenant ?? null}
                    scopeKey={activeTenantSlug} // if you prefer, you can later swap this to tenantId
                    config={selectedConfig}
                    userId={userId}
                    onTenantsReady={handleTenantsReady}
                >
                    <RealtimeDashboardBridge
                        tenantId={activeTenant?._id || ""}
                    ></RealtimeDashboardBridge>
                    {children}
                </DataHandlerContainer>
            ) : (
                <div>No config found for tenant: {activeTenantIndustry}</div>
            )}
        </TenantDataContext.Provider>
    );
}

export { TenantDataContainer, TenantDataContext };
