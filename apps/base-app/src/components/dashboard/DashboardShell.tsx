"use client";
import React, { useContext, useMemo, useState, useSyncExternalStore } from "react";
import {
  SideNav,
  SidebarProvider,
  SidebarInset,
  ContentAreaSkeleton,
} from "@moix197/base-ui";
import { Notification } from "@moix197/notifications";
import {
  DashboardDataContext,
  DashboardSeedContext,
  useDashboardData,
  useCategoryStatus,
} from "@moix197/dashboard";
import { DashboardContext, useDashboardRoot } from "@/DashboardContext";
import {
  AuthProvider,
  SessionInvalidationListener,
  UserSessionDataContainer,
  useUserSessionData,
} from "@moix197/auth";
import type { DashboardPageSeed } from "@/lib/dashboardSeed";
import { LocaleProvider, resolveLocaleFromPreference, uiStrings, useLocale } from "@moix197/i18n";
import { FaHome } from "@react-icons/all-files/fa/FaHome";
import { FaServer } from "@react-icons/all-files/fa/FaServer";
import { useRouter } from "next/navigation";
import { useTenantData } from "@moix197/workspaces";
import {
  getLocalStorage,
  readProperty,
  setUserLastTenantSlug,
  shouldShowDashboardSkeleton,
} from "@moix197/helpers";
import type { ConfigIconRef, DataRecord } from "@moix197/helpers";
import type { NavItem } from "@moix197/base-ui";
import type {
  DashboardItem,
  ResolvedClientCategoryConfig,
  ResolvedClientConfigMap,
} from "@moix197/dashboard";
import {
  buildUrlParamsFromStorage,
  type UrlParamSpecMap,
} from "@moix197/dashboard";
import { WorkspaceLoadErrorAlert } from "@/components/WorkspaceLoadErrorAlert";
import { useSeedOnce } from "@/components/dashboard/useSeedOnce";
import { ThemeSyncer } from "@/components/ThemeSyncer";
import { BrandingSyncer } from "@/components/BrandingSyncer";
import { DashboardLocaleBridge } from "@/components/DashboardLocaleBridge";

/** A filter preset as the preset manager caches it in localStorage (read back as stored). */
type StoredPreset = {
  filters?: DataRecord;
  sortField?: string;
  sortOrder?: string;
};

/** A side-nav entry plus the `menuPosition` it is sorted by. */
type LayoutNavItem = NavItem & { menuPosition: string | number };

/** The config entries; like the direct `value.data` reads, a missing config throws. */
function requireConfigEntries(
  config: ResolvedClientConfigMap,
): [string, ResolvedClientCategoryConfig][] {
  return Object.entries(config).map(([key, value]) => {
    if (value === undefined) {
      throw new TypeError("Cannot read properties of undefined (reading 'data')");
    }
    return [key, value];
  });
}

/**
 * A nav parent's icon. Configs give a component or `""` (no icon); a named
 * icon (string) is not resolved for the nav, so it renders none (as `""`).
 */
function navParentIcon(icon: ConfigIconRef | undefined): NavItem["icon"] {
  return typeof icon === "string" ? undefined : icon;
}

// Helper function to build category href with saved filters and sorting
function buildCategoryHref(
  tenantSlug: string | undefined,
  category: string,
  tenantId: string | undefined,
  userTenantId: string | undefined,
  canReadStorage: boolean,
): string {
  if (!tenantSlug || !tenantId || !canReadStorage) return `/dashboard/${tenantSlug}/${category}`;

  const params = new URLSearchParams();

  // dateFilter is a top-level toggle (sibling of view), independent of
  // default preset. Read once and append below to whichever URL we
  // build, so sidebar nav arrives with the correct URL on first paint —
  // same affordance as view/filters/sort.
  const dateFilterStorageKey = `tenant_${tenantId}_category_dateFilter_${category}`;
  const savedDateFilter = getLocalStorage<string>(dateFilterStorageKey, "all");
  const appendDateFilterIfSet = (p: URLSearchParams) => {
    if (savedDateFilter && savedDateFilter !== "all") {
      p.set("dateFilter", savedDateFilter);
    }
  };

  // Check for default preset first
  const defaultPresetKey = `tenant_${tenantId}_user_${userTenantId}_category_${category}_defaultPreset`;
  const defaultPresetId = getLocalStorage<string>(defaultPresetKey, null);

  if (defaultPresetId && userTenantId) {
    // Load default preset from cache
    const cachedPresetKey = `tenant_${tenantId}_user_${userTenantId}_category_${category}_preset_${defaultPresetId}`;
    const cachedPreset = getLocalStorage<StoredPreset>(cachedPresetKey, null);

    if (cachedPreset) {
      // Use default preset's filters and sorting
      Object.keys(cachedPreset.filters || {}).forEach((key) => {
        const value = cachedPreset.filters?.[key];
        // Stored filter values are JSON scalars; String() reads them as toString() / set() did.
        if (value && String(value).trim() !== "") {
          params.set(key, String(value));
        }
      });

      if (cachedPreset.sortField) {
        params.set("_sort", cachedPreset.sortField);
        params.set("_order", cachedPreset.sortOrder || "asc");
      }

      appendDateFilterIfSet(params);

      const queryString = params.toString();
      return `/dashboard/${tenantSlug}/${category}${
        queryString ? `?${queryString}` : ""
      }`;
    }
  }

  // No default preset — use last saved filters and sorting.
  // Build the same spec the category page uses so we read the same storage keys
  // in the same order, with the same per-kind parsing rules as useUrlState's
  // hydration logic (via buildUrlParamsFromStorage).
  const categorySpec: UrlParamSpecMap = {
    filters: {
      kind: "record",
      reserved: ["view", "dateFilter", "_sort", "_order", "_limit", "_offset"],
      localStorage: { key: `tenant_${tenantId}_category_filters_${category}` },
    },
    _sort: {
      kind: "string",
      default: "",
      localStorage: { key: `tenant_${tenantId}_category_sortField_${category}` },
    },
    _order: {
      kind: "enum",
      values: ["asc", "desc"],
      default: "asc",
      localStorage: { key: `tenant_${tenantId}_category_sortOrder_${category}` },
    },
    view: {
      kind: "string",
      default: "all",
      localStorage: { key: `tenant_${tenantId}_category_view_${category}` },
    },
  };

  const storedParams = buildUrlParamsFromStorage(
    categorySpec,
    (key) => getLocalStorage<string>(key, null),
  );

  storedParams.forEach((value, key) => {
    params.set(key, value);
  });

  appendDateFilterIfSet(params);

  const queryString = params.toString();
  return `/dashboard/${tenantSlug}/${category}${
    queryString ? `?${queryString}` : ""
  }`;
}

const subscribeNever = () => () => {};

/** False on the server and while the browser takes over its HTML, then true. */
function useIsHydrated(): boolean {
  return useSyncExternalStore(subscribeNever, () => true, () => false);
}

function DashboardLayoutContent({
  children,
  rendersPage,
}: {
  children: React.ReactNode;
  /** The page can be part of the server's HTML. */
  rendersPage: boolean;
}) {
  const isHydrated = useIsHydrated();
  const { config, getCachedData } = useContext(DashboardDataContext);
  const { session } = useUserSessionData();
  const { availableTenants, branding } = useDashboardRoot(); // Get tenant list from DashboardContext (single source of truth)
  const router = useRouter();
  const { activeTenant, configState } = useTenantData();
  const { locale } = useLocale();

  // Shared filter for both the data fetch and the status read. Extracted
  // into a single local so the two call sites cannot drift apart — a key
  // mismatch would leave phase at `idle` forever. Null (session/tenant not
  // yet resolved) correctly maps to `idle` → skeleton via the loading
  // condition below.
  const userTenantFilter =
    session?.user?.id && activeTenant?._id
      ? { userId: session.user.id, tenantId: activeTenant._id }
      : null;
  const [currentUserTenant, setCurrentUserTenant] = useState<DashboardItem[] | null>(
    () => getCachedData("userTenants", userTenantFilter),
  );

  // Fetch the userTenant record (membership) for current user + active tenant
  // Note: This is different from availableTenants - this is the membership record
  useDashboardData(
    "userTenants",
    setCurrentUserTenant,
    false,
    userTenantFilter,
  );

  const userTenantsStatus = useCategoryStatus("userTenants", userTenantFilter);

  // Show skeleton when config is not ready (idle or loading), or while the
  // userTenants fetch has not resolved. Treat `invalidated` as loading for
  // UI purposes — a re-fetch is imminent. The `hasActiveTenant` guard skips
  // the userTenants gate on global routes (e.g. `/dashboard/acceptinvite`)
  // where the fetch never dispatches.
  const shouldShowSkeleton = shouldShowDashboardSkeleton({
    configStatus: configState?.status,
    userTenantsPhase: userTenantsStatus.phase,
    hasActiveTenant: !!activeTenant?._id,
  });

  const userTenantId = currentUserTenant?.[0]?._id;

  // Surface userTenants fetch errors explicitly instead of leaving the layout
  // in an infinite skeleton. Non-redirect fallback — the user stays on the
  // same URL so they can retry with a refresh.
  if (userTenantsStatus.phase === "error") {
    return (
      <div className="flex h-screen bg-primary items-center justify-center p-6">
        <WorkspaceLoadErrorAlert
          error={userTenantsStatus.error}
          className="max-w-xl"
        />
      </div>
    );
  }

  const navItems: LayoutNavItem[] = [
    {
      href: `/dashboard/${activeTenant?.slug}`,
      label: uiStrings.nav.home[locale],
      menuPosition: 0,
      icon: FaHome,
      categoryKey: "home",
      routeCategory: "home",
      navOrder: 1,
    },
    ...requireConfigEntries(config)
      .filter(([, value]) => !value.data.hideFromNav)
      .map(([key, value]) => {
        return {
          href: buildCategoryHref(
            activeTenant?.slug,
            key,
            activeTenant?._id,
            userTenantId,
            isHydrated,
          ),
          label: value.data.pluralName || key,
          menuPosition: value?.data?.menuPosition || "",
          icon: value?.data?.icon || undefined,
          navParent: value?.data?.navParent,
          navOrder: value?.data?.navOrder,
          categoryKey: value.data.name || key,
          routeCategory: key,
        };
      }),
    // System admin sub-block: shown only when the active tenant is the system
    // tenant (slug matches NEXT_PUBLIC_SYSTEM_TENANT_SLUG) AND the user is an
    // owner. queue-history and user-activity are now config-driven via
    // navParent: "system-admin" on their respective configs.
    ...(session?.user?.role === "owner" &&
    process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG &&
    activeTenant?.slug === process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG
      ? [
          // Parent stub — renders the collapsible "System admin" group header.
          {
            label: uiStrings.nav.systemAdmin[locale],
            menuPosition: 1000,
            icon: FaServer,
            categoryKey: "system-admin",
            routeCategory: "system-admin",
            navOrder: 1000,
          },
          // Child entry under the "System admin" group.
          {
            href: `/dashboard/${activeTenant.slug}/queue-management`,
            label: uiStrings.nav.queueManagement[locale],
            menuPosition: 1001,
            icon: FaServer,
            categoryKey: "queue-management",
            routeCategory: "queue-management",
            navParent: "system-admin",
          },
          {
            href: `/dashboard/${activeTenant.slug}/billing-admin`,
            label: uiStrings.nav.billingAdmin[locale],
            menuPosition: 1002,
            icon: FaServer,
            categoryKey: "billing-admin",
            routeCategory: "billing-admin",
            navParent: "system-admin",
          },
        ]
      : []),
  ];

  // Auto-inject parent stub nav items for any navParentDef key not already present
  const existingCategoryKeys = new Set(navItems.map((i) => i.categoryKey).filter(Boolean));
  const parentStubs = new Map<string, LayoutNavItem & { categoryKey: string }>();
  requireConfigEntries(config).forEach(
    ([, value]) => {
      const def = value.data?.navParentDef;
      if (def && !existingCategoryKeys.has(def.key) && !parentStubs.has(def.key)) {
        parentStubs.set(def.key, {
          label: def.label,
          categoryKey: def.key,
          icon: navParentIcon(def.icon),
          navOrder: def.navOrder,
          menuPosition: "",
          actions: def.actions?.map((action) => ({
            ...action,
            href: action.href
              ? buildCategoryHref(activeTenant?.slug, action.href, activeTenant?._id, userTenantId, isHydrated)
              : undefined,
          })),
        });
      }
    },
  );
  navItems.push(...parentStubs.values());

  const sortedNavItems = [...navItems].sort((a, b) => {
    const getOrder = (pos?: string | number) =>
      pos === undefined || pos === "" ? Infinity : Number(pos);

    return getOrder(a.menuPosition) - getOrder(b.menuPosition);
  });
  return (
    <div className="flex h-screen bg-primary">
      {/* Syncs the stored theme preference from DB into the root ThemeProvider */}
      <ThemeSyncer />
      <BrandingSyncer branding={branding} />
      <SidebarProvider
        className="flex w-full"
        style={{ "--sidebar-width": "250px" } as React.CSSProperties}
      >
        <SideNav
          className="bg-secondary dark:bg-primary w-[250px] flex-shrink-0"
          navItems={activeTenant?._id ? sortedNavItems : []}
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
              availableTenants?.map((item) => ({
                _id: item?._id,
                label: item?.name,
                url: `/dashboard/${item?.slug}`,
                slug: item?.slug,
              })) || [],
            configItems: [
              {
                label: uiStrings.nav.newWorkspace[locale],
                url: "/dashboard/workspaces/new",
              },
              {
                label: uiStrings.nav.manageWorkspace[locale],
                url: activeTenant?.slug
                  ? `/dashboard/${activeTenant?.slug}/manage`
                  : "",
              },
            ],
            activeItem: activeTenant,
            cb: async (tenant) => {
              if (tenant?._id == activeTenant?._id) return;
              // Save the selected tenant to user-specific localStorage
              if (session?.user?.id) {
                setUserLastTenantSlug(session.user.id, tenant?.slug);
              }
              router.push(`/dashboard/${tenant?.slug}`);
            },
          }}
          title={branding.appName}
          logo={{ src: branding.logo ?? "", alt: branding.appName }}
          activeTenantId={activeTenant?._id}
          isLoading={shouldShowSkeleton}
        />
        <SidebarInset className="bg-fourth  text-secondary flex-1 min-h-fit">
          {shouldShowSkeleton || (!rendersPage && !isHydrated) ? <ContentAreaSkeleton /> : children}
        </SidebarInset>
      </SidebarProvider>
      <Notification />
    </div>
  );
}

function seededLocale(seed: DashboardPageSeed | null) {
  const preferences = seed?.workspace?.lists.find(({ category }) => category === "userPreferences");
  const locale = readProperty(preferences?.rows[0]?.preferences, "locale");
  return resolveLocaleFromPreference(typeof locale === "string" ? locale : null);
}

/**
 * The dashboard's client providers and chrome. `seed` is what the server read
 * for the page being opened (`lib/dashboardPreload.ts`); the browser fetches
 * whatever it does not have.
 */
export function DashboardShell({
  children,
  seed: receivedSeed,
}: Readonly<{ children: React.ReactNode; seed: DashboardPageSeed | null }>) {
  const seed = useSeedOnce(receivedSeed);
  const { userId, workspace } = seed ?? {};
  const dataSeed = useMemo(
    () => (userId && workspace ? { userId, tenantId: workspace.tenantId, lists: workspace.lists } : null),
    [userId, workspace],
  );

  return (
    <AuthProvider session={seed?.session}>
      {/* 401 session_invalid from any API call -> sign out + /login, once */}
      <SessionInvalidationListener />
      <UserSessionDataContainer>
        <LocaleProvider initialLocale={seededLocale(seed)}>
          <DashboardSeedContext.Provider value={dataSeed}>
            <DashboardContext seed={seed}>
              <DashboardLocaleBridge />
              <DashboardLayoutContent rendersPage={workspace?.rendersPage ?? false}>
                {children}
              </DashboardLayoutContent>
            </DashboardContext>
          </DashboardSeedContext.Provider>
        </LocaleProvider>
      </UserSessionDataContainer>
    </AuthProvider>
  );
}
