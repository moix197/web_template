/// <reference path="../types/hostApp.d.ts" />
import RealtimeDashboardBridge from "@/RealtimeDashboardBrige";
import {
    createContext,
    useCallback,
    useEffect,
    useMemo,
    useState,
    type ComponentType,
    type Dispatch,
    type ReactNode,
    type SetStateAction,
} from "react";
import { setUserLastTenantSlug, isRecord, type ConfigState } from "@moix197/helpers";

/** A workspace (tenant) as the dashboard hands it to this package. */
export type WorkspaceTenant = {
    _id: string;
    slug: string;
    status?: string;
    industry?: string;
};

/** One category entry inside a tenant config bundle. */
export interface TenantConfigCategory {
    name: string;
    config: unknown;
}

/** `common`, `system` and one key per industry; opaque until `readCategories` narrows an entry. */
export type TenantConfigBundle = Readonly<Record<string, unknown>>;

function isWorkspaceTenant(value: unknown): value is WorkspaceTenant {
    return isRecord(value) && typeof value._id === "string" && typeof value.slug === "string";
}

function isCategoryEntry(value: unknown): value is TenantConfigCategory {
    return isRecord(value) && typeof value.name === "string";
}

function readCategories(entry: unknown): TenantConfigCategory[] {
    if (!isRecord(entry) || !Array.isArray(entry.categories)) return [];
    return entry.categories.filter(isCategoryEntry);
}

export interface TenantDataContextValue {
    activeTenantIndustry: string;
    setActiveTenantIndustry: Dispatch<SetStateAction<string>>;
    activeTenant: WorkspaceTenant | null;
    activeTenantSlug: string;
    configState: ConfigState;
}

const TenantDataContext = createContext<TenantDataContextValue | null>(null);

interface TenantDataHandlerProps {
    config: { categories: TenantConfigCategory[] };
    children: ReactNode;
    scopeKey?: string;
    activeTenantId?: string;
    activeTenant?: WorkspaceTenant | null;
    userId?: string;
    onTenantsReady?: (tenants: unknown, scopeKey?: string) => void;
}

function TenantDataContainer({
    children,
    configByTenant,
    activeTenantSlug, // slug in the URL (source of truth)
    DataHandlerContainer,
    userId,
    configState = { status: "idle" },
    userTenants = [], // Tenants from DashboardContext (single source of truth)
}: {
    children: ReactNode;
    configByTenant: TenantConfigBundle;
    activeTenantSlug: string;
    userId?: string;
    configState?: ConfigState;
    userTenants?: readonly WorkspaceTenant[];
    DataHandlerContainer: ComponentType<TenantDataHandlerProps>;
}) {
    // Empty until the tenants arrive from Dashboard, unless they are there at mount
    const [activeTenant, setActiveTenant] = useState<WorkspaceTenant | null>(
        () =>
            (activeTenantSlug && userTenants.find((t) => t?.slug === activeTenantSlug)) || null,
    );
    const [activeTenantIndustry, setActiveTenantIndustry] =
        useState<string>(activeTenant?.industry || "");
    // Store tenants list for immediate lookups on tenant switch
    const [tenantsList, setTenantsList] = useState<readonly WorkspaceTenant[]>(activeTenant ? userTenants : []);

    // Effect: Use userTenants from DashboardContext (single source of truth)
    // This runs when DashboardContext passes fresh tenant data
    useEffect(() => {
        if (!activeTenantSlug || userTenants.length === 0) return;

        const match = userTenants.find(
            (t) => String(t?.slug) === String(activeTenantSlug),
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
        (tenants: unknown) => {
            if (!Array.isArray(tenants)) return;

            // Keep only entries shaped like a workspace (JSON from the dashboard always is).
            const workspaces: WorkspaceTenant[] = tenants.filter(isWorkspaceTenant);

            // Store tenants list for later lookups (tenant switching)
            setTenantsList(workspaces);

            const matchBySlug = workspaces.find(
                (t) => String(t.slug) === String(activeTenantSlug),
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
                (t) => String(t?.slug) === String(activeTenantSlug),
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
        const common = readCategories(configByTenant?.common);
        const byIndustry = activeTenantIndustry
            ? readCategories(configByTenant[activeTenantIndustry])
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
