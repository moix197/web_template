"use client";

import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuAction,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "../ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";
import { SideNavSkeleton } from "../skeletons/SideNavSkeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import Link from "next/link";
import { useContext, useMemo } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { IoIosSettings } from "@react-icons/all-files/io/IoIosSettings";
import { RiCheckboxMultipleBlankFill } from "@react-icons/all-files/ri/RiCheckboxMultipleBlankFill";
import type { ComponentType } from "react";
import { useRouter, useParams, usePathname } from "next/navigation";
import { DashboardDataContext } from "@moix197/dashboard";
import { prefetchDashboardData, isTouchDevice } from "@moix197/helpers";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "../../lib/utils";
import { uiStrings, useLocale } from "@moix197/i18n";

/** A nav icon: any component taking a `className` (react-icons, SVG components). */
type NavIcon = ComponentType<{ className?: string }>;

export type NavAction = {
  /** What the icon stands for, for screen readers. Default: the label of its menu item. */
  label?: string;
  icon?: NavIcon;
  href?: string;
  onClick?: () => void;
};

export type NavItem = {
  href?: string;
  label: string;
  icon?: NavIcon;
  onClick?: () => void;
  navParent?: string;
  navOrder?: number;
  categoryKey?: string;
  routeCategory?: string;
  actions?: NavAction[];
};

/** `label` is unset for a tenant without a name (renders empty, as before). */
type WorkspaceItem = { _id: string; label?: string; url: string; slug: string };

type SideNavProps = {
  navItems: NavItem[];
  title?: string;
  workspaceData?: {
    items?: WorkspaceItem[];
    configItems?: { label: string; url: string }[];
    activeItem?: { _id?: string; name?: string; slug?: string } | null;
    cb: (item: WorkspaceItem) => Promise<unknown>;
  };
  /** Session user fields (each may be `null` / unset). */
  user?: {
    name?: string | null;
    email?: string | null;
    role?: string | null;
    image?: string | null;
  };
  logo?: {
    src: string;
    alt: string;
  };
  className?: string;
  activeTenantId?: string;
  isLoading?: boolean;
};

/** The menu is dark in both modes, so its small buttons need the menu's light text. */
const NAV_ACTION_TEXT =
  "text-primary dark:text-secondary hover:text-primary dark:hover:text-secondary";

function SideNav({
  navItems = [] as NavItem[],
  workspaceData,
  user,
  title = "",
  logo = { src: "", alt: "" },
  className = "",
  activeTenantId,
  isLoading = false,
}: SideNavProps) {
  // All hooks must be called before any early returns
  const { isMobile, setOpenMobile } = useSidebar();
  const params = useParams();
  const pathName = usePathname();
  const { getAllItems } = useContext(DashboardDataContext);
  const router = useRouter();
  const { locale } = useLocale();

  const isTouch = isTouchDevice();

  const lastSegment = useMemo(
    () => pathName.split("/").filter(Boolean).pop() ?? "",
    [pathName],
  );

  // Organize nav items into top-level and nested
  const { topLevelItems, childrenMap } = useMemo(() => {
    const topLevel = navItems
      .filter((item) => !item.navParent)
      .sort((a, b) => {
        const getOrder = (navOrder?: number) =>
          navOrder === undefined ? Infinity : navOrder;
        return getOrder(a.navOrder) - getOrder(b.navOrder);
      });
    const childMap = navItems.reduce(
      (acc, item) => {
        if (item.navParent) {
          let siblings = acc[item.navParent];
          if (!siblings) {
            siblings = [];
            acc[item.navParent] = siblings;
          }
          siblings.push(item);
        }
        return acc;
      },
      {} as Record<string, NavItem[]>,
    );
    return { topLevelItems: topLevel, childrenMap: childMap };
  }, [navItems]);

  const handleNavigationClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  const handlePrefetch = (href: string) => {
    if (!href || !activeTenantId) return;
    prefetchDashboardData(getAllItems, { href });
    router.prefetch(href);
  };

  // Show skeleton when loading
  if (isLoading) {
    return <SideNavSkeleton className={className} title={title} />;
  }

  return (
    <Sidebar className={`h-full border-r border-third-darker ${className}`}>
      {/* Header with workspace switcher */}
      <SidebarHeader className="pb-0">
        {/* App Name Section */}
        {title && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" className="pointer-events-none">
                {logo?.src && (
                  <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-third/10">
                    <img
                      src={logo.src}
                      alt={logo.alt}
                      className="h-5 w-5 rounded"
                    />
                  </div>
                )}
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-semibold text-primary dark:text-secondary tracking-tight">
                    {title}
                  </span>
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
        {/* Workspace Switcher */}
        <SidebarMenu>
          <SidebarMenuItem>
            {workspaceData?.items && workspaceData.items.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger className="cursor-pointer" asChild>
                  <SidebarMenuButton
                    size="lg"
                    className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                  >
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-third/10 text-third">
                        {logo?.src ? (
                          <img
                            src={logo.src}
                            alt={logo.alt}
                            className="h-5 w-5 rounded"
                          />
                        ) : (
                          <RiCheckboxMultipleBlankFill className="h-4 w-4" />
                        )}
                      </div>
                      <div className="flex flex-col gap-0.5 leading-none min-w-0">
                        <span className="text-[10px] font-medium uppercase tracking-wider text-primary dark:text-secondary">
                          {uiStrings.nav.workspace[locale]}
                        </span>
                        <span className="font-semibold text-sm text-primary dark:text-secondary truncate">
                          {workspaceData?.activeItem?.name ||
                            uiStrings.nav.selectWorkspace[locale]}
                        </span>
                      </div>
                    </div>
                    <ChevronDown className="text-primary dark:text-secondary/40 ml-auto h-4 w-4 shrink-0" />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  className="w-56"
                  side={isMobile ? "bottom" : "right"}
                  align="start"
                >
                  {workspaceData.items.length > 0 && (
                    <DropdownMenuLabel className="text-muted-foreground flex items-center">
                      <RiCheckboxMultipleBlankFill
                        size="18"
                        className="mr-2"
                      ></RiCheckboxMultipleBlankFill>
                      <span className="text-[10px] uppercase tracking-wider">
                        {uiStrings.nav.workspaces[locale]}
                      </span>
                    </DropdownMenuLabel>
                  )}
                  {workspaceData.items.map((item) => (
                    <DropdownMenuItem
                      key={item._id}
                      onClick={() => workspaceData.cb(item)}
                      className={`${cn(
                        workspaceData?.activeItem?.slug === item?.slug
                          ? "bg-sidenav-active"
                          : "",
                      )}`}
                    >
                      {item.label}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />

                  {workspaceData?.activeItem && (
                    <DropdownMenuItem asChild>
                      <Link
                        href={`/dashboard/${workspaceData.activeItem.slug}/tenants/${workspaceData.activeItem._id}`}
                        onClick={handleNavigationClick}
                      >
                        <IoIosSettings className="mr-2 h-4 w-4" />
                        {uiStrings.nav.manageWorkspace[locale]}
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <Link
                      href="/dashboard/workspaces/new"
                      onClick={handleNavigationClick}
                    >
                      <FaPlus className="mr-2 h-4 w-4" />
                      {uiStrings.nav.newWorkspace[locale]}
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <SidebarMenuButton size="lg">
                <div className="flex items-center gap-2.5 flex-1">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sidebar-accent">
                    {logo?.src ? (
                      <img
                        src={logo.src}
                        alt={logo.alt}
                        className="h-5 w-5 rounded"
                      />
                    ) : (
                      <RiCheckboxMultipleBlankFill className="h-4 w-4 text-primary dark:text-secondary" />
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5 leading-none">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-primary dark:text-secondary">
                      {uiStrings.nav.workspace[locale]}
                    </span>
                    <span className="font-semibold text-sm text-primary dark:text-secondary">
                      {uiStrings.nav.none[locale]}
                    </span>
                  </div>
                </div>
              </SidebarMenuButton>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      {/* Gradient separator — more refined than a flat line */}
      <div className="mx-4 h-px bg-gradient-to-r from-transparent via-sidebar-border to-transparent" />

      {/* Main navigation */}
      <SidebarContent className="h-full py-3 px-2">
        <SidebarMenu className="gap-0.5">
          {topLevelItems.map((item: NavItem, index: number) => {
            const children = childrenMap[item.categoryKey || ""] || [];
            const hasChildren = children.length > 0;

            // Items with children - use inline Collapsible
            if (hasChildren) {
              const sortedChildren = children.sort((a, b) => {
                const getOrder = (navOrder?: number) =>
                  navOrder === undefined ? Infinity : navOrder;
                return getOrder(a.navOrder) - getOrder(b.navOrder);
              });
              const hasActiveChild = sortedChildren.some(
                (child) =>
                  child.routeCategory &&
                  params?.category === child.routeCategory,
              );

              return (
                <Collapsible
                  key={`nav-item-${index}`}
                  defaultOpen={hasActiveChild}
                  className="group/collapsible cursor-pointer"
                >
                  <SidebarMenuItem>
                    <CollapsibleTrigger
                      asChild
                      className="border-l-2 border-transparent hover:border-third/40 rounded-l-none  data-[active=true]:bg-fourth/50 data-[active=true]:border-third/80 cursor-pointer"
                    >
                      <SidebarMenuButton
                        isActive={hasActiveChild}
                        className="text-primary dark:text-secondary"
                      >
                        {item.icon && (
                          <item.icon className="h-[18px] w-[18px]" />
                        )}
                        <span className="flex-1 text-[13px] font-medium tracking-wide">
                          {item.label}
                        </span>
                        <ChevronRight className="ml-auto h-3.5 w-3.5 opacity-50 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    {item.actions?.map((action, actionIndex) =>
                      action.href ? (
                        <SidebarMenuAction
                          key={`nav-action-${actionIndex}`}
                          asChild
                          showOnHover
                          className={cn(NAV_ACTION_TEXT, "md:opacity-100")}
                        >
                          <Link
                            href={action.href}
                            onClick={handleNavigationClick}
                            aria-label={action.label ?? item.label}
                          >
                            {action.icon && <action.icon />}
                          </Link>
                        </SidebarMenuAction>
                      ) : (
                        <SidebarMenuAction
                          key={`nav-action-${actionIndex}`}
                          showOnHover
                          className={NAV_ACTION_TEXT}
                          onClick={action.onClick}
                          aria-label={action.label ?? item.label}
                        >
                          {action.icon && <action.icon />}
                        </SidebarMenuAction>
                      ),
                    )}
                    <CollapsibleContent>
                      <SidebarMenuSub className="border-primary/40 dark:border-secondary/40">
                        {sortedChildren.map((child, childIndex) => {
                          const isChildActive = child.routeCategory
                            ? params?.category === child.routeCategory
                            : false;
                          const childHref = child?.href;

                          return childHref ? (
                            <SidebarMenuSubItem key={`nav-child-${childIndex}`}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={isChildActive}
                                className={
                                  isChildActive
                                    ? "bg-sidenav-active font-medium"
                                    : ""
                                }
                              >
                                <Link
                                  href={childHref}
                                  onClick={handleNavigationClick}
                                  onMouseEnter={
                                    !isTouch
                                      ? () => handlePrefetch(childHref)
                                      : undefined
                                  }
                                  onTouchStart={
                                    isTouch
                                      ? () => handlePrefetch(childHref)
                                      : undefined
                                  }
                                  className={cn(
                                    "border-l-[2.5px] rounded-l-none uppercase text-xs",
                                    isChildActive
                                      ? "border-l-third text-primary dark:text-secondary"
                                      : "border-l-transparent text-primary dark:text-secondary/70 hover:text-primary dark:text-secondary hover:border-l-third/30",
                                  )}
                                >
                                  {child.icon && (
                                    <child.icon className="mr-2 h-4 w-4" />
                                  )}
                                  {child.label}
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ) : (
                            <SidebarMenuSubItem key={`nav-child-${childIndex}`}>
                              <SidebarMenuSubButton
                                isActive={isChildActive}
                                className={cn(
                                  "border-l-[2.5px] rounded-l-none uppercase text-xs",
                                  isChildActive
                                    ? "bg-sidenav-active font-medium border-l-third text-primary dark:text-secondary"
                                    : "border-l-transparent text-primary dark:text-secondary/70 hover:text-primary dark:text-secondary hover:border-l-third/30",
                                )}
                                onClick={() => {
                                  child?.onClick?.();
                                  handleNavigationClick();
                                }}
                              >
                                {child.icon && (
                                  <child.icon className="mr-2 h-4 w-4" />
                                )}
                                {child.label}
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              );
            }

            // Compute active state for regular items
            const isActive = item.routeCategory
              ? params?.category === item.routeCategory ||
                (!params?.category && item.routeCategory === "home")
              : false;

            // Regular items without children
            const itemHref = item?.href;
            return itemHref ? (
              <SidebarMenuItem key={`nav-item-${index}`} className="mb-0.5">
                <SidebarMenuButton asChild isActive={isActive}>
                  <Link
                    href={itemHref}
                    onClick={handleNavigationClick}
                    onMouseEnter={
                      !isTouch ? () => handlePrefetch(itemHref) : undefined
                    }
                    onTouchStart={
                      isTouch ? () => handlePrefetch(itemHref) : undefined
                    }
                    className={cn(
                      "border-l-[2.5px] rounded-l-none uppercase",
                      isActive
                        ? "border-l-third text-primary dark:text-secondary"
                        : "border-l-transparent text-primary dark:text-secondary/70 hover:text-primary dark:text-secondary hover:border-l-third/30",
                    )}
                  >
                    {item.icon && <item.icon className="!h-[18px] !w-[18px]" />}
                    <span className="text-[13px] tracking-wide">
                      {item.label}
                    </span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ) : (
              <SidebarMenuItem key={`nav-item-${index}`}>
                <SidebarMenuButton
                  onClick={() => item?.onClick?.()}
                  className="text-primary dark:text-secondary/70 hover:text-primary dark:text-secondary"
                >
                  {item.icon && <item.icon className="h-[18px] w-[18px]" />}
                  <span className="text-[13px] font-medium tracking-wide">
                    {item.label}
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarContent>

    </Sidebar>
  );
}

export { SideNav };
