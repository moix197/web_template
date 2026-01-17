import RealtimeDashboardBridge from "@/RealtimeDashboardBrige";
import { createContext, useCallback, useMemo, useState } from "react";
import { setLocalStorage } from "@moix197/helpers";

const TenantDataContext = createContext<any>(null);

function TenantDataContainer({
    children,
    configByTenant,
    activeTenantSlug, // slug in the URL (source of truth)
    DataHandlerContainer,
    userId,
    configsLoading = false,
}: {
    children: React.ReactNode;
    configByTenant: Record<string, any>;
    activeTenantSlug: string;
    userId?: string;
    configsLoading?: boolean;
    DataHandlerContainer: React.ComponentType<{
        config: any;
        children: React.ReactNode;
        scopeKey?: string;
        activeTenantId?: string;
        userId?: string;
        onTenantsReady?: (tenants: any, scopeKey?: string) => void;
    }>;
}) {
    // Start empty; will be populated once tenants arrive from Dashboard
    const [activeTenantIndustry, setActiveTenantIndustry] =
        useState<string>("");
    const [activeTenant, setActiveTenant] = useState<any>(null);

    // Receive tenants list ONCE per scopeKey from Dashboard and resolve industry via slug
    const handleTenantsReady = useCallback(
        (tenants: any[]) => {
            if (!Array.isArray(tenants)) return;

            const matchBySlug = tenants.find(
                (t: any) => String(t?.slug) === String(activeTenantSlug)
            );
            setActiveTenant(matchBySlug || null);
            const nextIndustry: string = matchBySlug?.industry || "";

            if (nextIndustry && nextIndustry !== activeTenantIndustry) {
                setActiveTenantIndustry(nextIndustry);
            }

            // Save the active tenant slug to localStorage when loaded
            if (matchBySlug?.slug) {
                setLocalStorage("lastTenantSlug", matchBySlug.slug);
            }
            console.log("finish handleTenantsReady");
        },
        [activeTenantSlug, activeTenantIndustry]
    );

    const selectedConfig = useMemo(() => {
        console.log("activeTenantIndustry", activeTenantIndustry);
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
                configsLoading,
            }}
        >
            {selectedConfig ? (
                <DataHandlerContainer
                    activeTenantId={activeTenant?._id || ""}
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
