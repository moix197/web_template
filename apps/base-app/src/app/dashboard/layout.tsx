"use client";
import React, { FC, SVGProps, useContext, useEffect, useState } from "react";
import {
    SideNav,
    SidebarProvider,
    SidebarInset,
    ContentAreaSkeleton,
} from "@moix197/base-ui";
import { Notification } from "@moix197/notifications";
import { DashboardDataContext, useDashboardData } from "@moix197/dashboard";
import { DashboardContext } from "@/DashboardContext";
import {
    AuthProvider,
    UserSessionDataContainer,
    UserSessionDataContext,
} from "@moix197/auth";
import { FaHome } from "@react-icons/all-files/fa/FaHome";
import { useRouter, useParams } from "next/navigation";
import { useTenantData } from "@moix197/workspaces";
import { setLocalStorage, getLocalStorage } from "@moix197/helpers";

// Helper function to build category href with saved filters and sorting
function buildCategoryHref(
    tenantSlug: string | undefined,
    category: string,
    tenantId: string | undefined,
    userTenantId: string | undefined,
): string {
    if (!tenantSlug || !tenantId) return `/dashboard/${tenantSlug}/${category}`;

    const params = new URLSearchParams();

    // Check for default preset first
    const defaultPresetKey = `tenant_${tenantId}_user_${userTenantId}_category_${category}_defaultPreset`;
    const defaultPresetId = getLocalStorage<string>(defaultPresetKey, null);

    if (defaultPresetId && userTenantId) {
        // Load default preset from cache
        const cachedPresetKey = `tenant_${tenantId}_user_${userTenantId}_category_${category}_preset_${defaultPresetId}`;
        const cachedPreset = getLocalStorage<any>(cachedPresetKey, null);

        if (cachedPreset) {
            // Use default preset's filters and sorting
            Object.keys(cachedPreset.filters || {}).forEach((key) => {
                const value = cachedPreset.filters[key];
                if (value && value.toString().trim() !== "") {
                    params.set(key, value);
                }
            });

            if (cachedPreset.sortField) {
                params.set("_sort", cachedPreset.sortField);
                params.set("_order", cachedPreset.sortOrder || "asc");
            }

            const queryString = params.toString();
            return `/dashboard/${tenantSlug}/${category}${
                queryString ? `?${queryString}` : ""
            }`;
        }
    }

    // No default preset - use last saved filters and sorting
    const viewStorageKey = `tenant_${tenantId}_category_view_${category}`;
    const filtersStorageKey = `tenant_${tenantId}_category_filters_${category}`;
    const sortingStorageKey = `tenant_${tenantId}_category_sorting_${category}`;

    const savedView = getLocalStorage<string>(viewStorageKey, "all");
    const savedFilters = getLocalStorage<Record<string, any>>(
        filtersStorageKey,
        {},
    );
    const savedSorting = getLocalStorage<{ field: string; order: string }>(
        sortingStorageKey,
        { field: "", order: "asc" },
    );

    // Add view if not default
    if (savedView !== "all") {
        params.set("view", savedView);
    }

    // Add filters
    Object.keys(savedFilters).forEach((key) => {
        const value = savedFilters[key];
        if (value && value.toString().trim() !== "") {
            params.set(key, value);
        }
    });

    // Add sorting if present
    if (savedSorting.field) {
        params.set("_sort", savedSorting.field);
        params.set("_order", savedSorting.order);
    }

    const queryString = params.toString();
    return `/dashboard/${tenantSlug}/${category}${
        queryString ? `?${queryString}` : ""
    }`;
}

function DashboardLayoutContent({ children }: { children: React.ReactNode }) {
    const { config } = useContext(DashboardDataContext);
    const { session } = useContext(UserSessionDataContext);
    const [workspaceData, setWorkspaceData] = useState<any>(null);
    const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);
    const [isConfirmedNewUser, setIsConfirmedNewUser] = useState(false);
    const router = useRouter();
    const params = useParams();
    const { activeTenant, configsLoading } = useTenantData();

    // Get tenantSlug from route params
    const tenantSlugFromParams = params?.tenantSlug as string | undefined;

    // Show skeleton unless: on tenant page OR confirmed new user
    // This ensures modal only shows after confirming: localStorage empty AND workspaceData empty e
    const shouldShowSkeleton =
        configsLoading || (!tenantSlugFromParams && !isConfirmedNewUser);

    useDashboardData("tenants", setWorkspaceData, false, null);

    // Determine if user is confirmed new (no localStorage AND no workspaceData)
    useEffect(() => {
        if (tenantSlugFromParams) {
            // On a tenant page, not a new user
            setIsConfirmedNewUser(false);
            return;
        }

        // At root: check localStorage and workspaceData
        const lastSlug = getLocalStorage<string>("lastTenantSlug");

        if (!lastSlug && workspaceData !== null && workspaceData.length === 0) {
            // localStorage empty AND database empty = confirmed new user
            setIsConfirmedNewUser(true);
        } else {
            setIsConfirmedNewUser(false);
        }
    }, [tenantSlugFromParams, workspaceData]);

    // Redirect to last active tenant when at /dashboard root or when tenant slug is invalid
    useEffect(() => {
        // Don't redirect if we have a valid tenant loaded
        if (tenantSlugFromParams && activeTenant?._id) return;

        // Wait for data to load
        if (!workspaceData || workspaceData.length === 0) return;

        const lastSlug = getLocalStorage<string>("lastTenantSlug");
        const targetTenant = lastSlug
            ? workspaceData.find(
                  (w: any) =>
                      w.slug === lastSlug && w.slug !== tenantSlugFromParams,
              )
            : null;
        const redirectSlug = targetTenant?.slug || workspaceData[0]?.slug;

        if (redirectSlug) {
            router.replace(`/dashboard/${redirectSlug}`);
        }
    }, [tenantSlugFromParams, workspaceData, activeTenant, router]);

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

    const navItems = [
        {
            href: `/dashboard/${activeTenant?.slug}`,
            label: "Home",
            menuPosition: 0,
            icon: FaHome,
            categoryKey: "home",
        },
        ...Object.entries(
            config as Record<
                string,
                {
                    data: {
                        name?: string;
                        hideFromNav?: boolean;
                        pluralName?: string;
                        menuPosition?: string;
                        icon?: FC<SVGProps<SVGSVGElement>>;
                        navParent?: string;
                        navOrder?: number;
                    };
                }
            >,
        )
            .filter(([_, value]) => !value.data.hideFromNav)
            .map(([key, value]) => {
                return {
                    href: buildCategoryHref(
                        activeTenant?.slug,
                        key,
                        activeTenant?._id,
                        userTenantId,
                    ),
                    label: value.data.pluralName || key,
                    menuPosition: value?.data?.menuPosition || "",
                    icon: value?.data?.icon || undefined,
                    navParent: value?.data?.navParent,
                    navOrder: value?.data?.navOrder,
                    categoryKey: value.data.name || key,
                };
            }),
    ].sort((a, b) => {
        const getOrder = (pos?: string | number) =>
            pos === undefined || pos === "" ? Infinity : Number(pos);

        return getOrder(a.menuPosition) - getOrder(b.menuPosition);
    });

    return (
        <div className="flex h-screen bg-primary">
            <SidebarProvider
                className="flex w-full"
                style={{ "--sidebar-width": "250px" } as React.CSSProperties}
            >
                <SideNav
                    className="w-[250px] flex-shrink-0"
                    navItems={activeTenant?._id ? navItems : []}
                    user={
                        session?.user
                            ? {
                                  name: session.user.name,
                                  role: session?.user?.role, //session?.user?.role,
                                  image: session?.user?.image,
                                  email: session?.user?.email,
                              }
                            : undefined
                    }
                    workspaceData={{
                        items:
                            workspaceData?.map((item: any) => ({
                                _id: item?._id,
                                label: item?.name,
                                url: `/dashboard/${item?.slug}`,
                                slug: item?.slug,
                            })) || [],
                        configItems: [
                            {
                                label: "new workspace",
                                url: "/dashboard/workspaces/new",
                            },
                            {
                                label: "manage",
                                url: activeTenant?.slug
                                    ? `/dashboard/${activeTenant?.slug}/manage`
                                    : "",
                            },
                        ],
                        activeItem: activeTenant,
                        cb: async (tenant) => {
                            if (tenant?._id == activeTenant?._id) return;
                            // Save the selected tenant to localStorage
                            setLocalStorage("lastTenantSlug", tenant?.slug);
                            router.push(`/dashboard/${tenant?.slug}`);
                        },
                    }}
                    title="Timioo"
                    activeTenantId={activeTenant?._id}
                    isLoading={shouldShowSkeleton}
                />
                <SidebarInset className="bg-fourth  text-secondary flex-1 min-h-fit">
                    {shouldShowSkeleton ? <ContentAreaSkeleton /> : children}
                </SidebarInset>
            </SidebarProvider>
            <Notification />
        </div>
    );
}

function DashboardLayoutAuthProvider({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <UserSessionDataContainer>
            <DashboardContext>
                <DashboardLayoutContent>{children}</DashboardLayoutContent>
            </DashboardContext>
        </UserSessionDataContainer>
    );
}

export default function DashboardLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <AuthProvider>
            <DashboardLayoutAuthProvider>
                {children}
            </DashboardLayoutAuthProvider>
        </AuthProvider>
    );
}
