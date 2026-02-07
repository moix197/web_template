"use client";

import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarSeparator,
    useSidebar,
} from "../ui/sidebar";
import { SideNavSkeleton } from "../skeletons/SideNavSkeleton";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Avatar } from "../avatars/Avatar";
import Link from "next/link";
import { useContext, useMemo } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { IoIosSettings } from "@react-icons/all-files/io/IoIosSettings";
import { RiCheckboxMultipleBlankFill } from "@react-icons/all-files/ri/RiCheckboxMultipleBlankFill";
import type { FC, SVGProps } from "react";
import { LogOutButton } from "@moix197/web_auth";
import { useRouter, useParams, usePathname } from "next/navigation";
import { DashboardDataContext } from "@moix197/dashboard";
import { prefetchDashboardData, isTouchDevice } from "@moix197/helpers";
import { ChevronDown } from "lucide-react";

type NavItem = {
    href?: string;
    label: string;
    icon?: FC<SVGProps<SVGSVGElement>>;
    onClick?: () => void;
    navParent?: string;
    navOrder?: number;
    categoryKey?: string;
};

type SideNavProps = {
    navItems: NavItem[];
    title?: string;
    workspaceData?: {
        items?: { _id: string; label: string; url: string; slug?: string }[];
        configItems?: { label: string; url: string }[];
        activeItem?: any;
        cb: (item: any) => Promise<any>;
    };
    user?: {
        name: string;
        email: string;
        role: string;
        image: string;
    };
    logo?: {
        src: string;
        alt: string;
    };
    className?: string;
    activeTenantId?: string;
    isLoading?: boolean;
};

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

    const isTouch = isTouchDevice();

    const lastSegment = useMemo(
        () => pathName.split("/").filter(Boolean).pop() ?? "",
        [pathName],
    );

    // Organize nav items into top-level and nested
    const { topLevelItems, childrenMap } = useMemo(() => {
        const topLevel = navItems.filter((item) => !item.navParent);
        const childMap = navItems.reduce(
            (acc, item) => {
                if (item.navParent) {
                    if (!acc[item.navParent]) {
                        acc[item.navParent] = [];
                    }
                    acc[item.navParent].push(item);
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
        <Sidebar
            className={`h-full dark:bg-primary border-gray-hover ${className}`}
        >
            {/* Header with workspace switcher */}
            <SidebarHeader>
                {/* App Name Section */}
                {title && (
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <SidebarMenuButton
                                size="lg"
                                className="pointer-events-none"
                            >
                                {logo?.src && (
                                    <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                                        <img
                                            src={logo.src}
                                            alt={logo.alt}
                                            className="h-5 w-5 rounded"
                                        />
                                    </div>
                                )}
                                <div className="flex flex-col gap-0.5 leading-none">
                                    <span className="font-semibold text-secondary uppercase">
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
                        {workspaceData?.items &&
                        workspaceData.items.length > 0 ? (
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    className="cursor-pointer"
                                    asChild
                                >
                                    <SidebarMenuButton
                                        size="lg"
                                        className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground "
                                    >
                                        <div className="flex items-center gap-2 flex-1">
                                            {logo?.src && (
                                                <img
                                                    src={logo.src}
                                                    alt={logo.alt}
                                                    className="h-6 w-6 rounded"
                                                />
                                            )}
                                            <div className="flex flex-col gap-0.5 leading-none">
                                                <span className="text-xs text-gray-500">
                                                    Active workspace
                                                </span>
                                                <span className="font-semibold text-sm text-secondary">
                                                    {workspaceData?.activeItem
                                                        ?.name ||
                                                        "Select workspace"}
                                                </span>
                                            </div>
                                        </div>
                                        <ChevronDown className="text-secondary ml-auto h-4 w-4" />
                                    </SidebarMenuButton>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    className="w-56"
                                    side={isMobile ? "bottom" : "right"}
                                    align="start"
                                >
                                    {workspaceData.items.length > 0 && (
                                        <DropdownMenuLabel className="text-gray-300 flex">
                                            <RiCheckboxMultipleBlankFill
                                                size="18"
                                                className="mr-2"
                                            ></RiCheckboxMultipleBlankFill>
                                            <span>WORKSPACES</span>
                                        </DropdownMenuLabel>
                                    )}
                                    {workspaceData.items.map((item) => (
                                        <DropdownMenuItem
                                            key={item._id}
                                            onClick={() =>
                                                workspaceData.cb(item)
                                            }
                                            className={
                                                workspaceData?.activeItem
                                                    ?.slug === item?.slug
                                                    ? "bg-secondary/10"
                                                    : ""
                                            }
                                        >
                                            {item.label}
                                        </DropdownMenuItem>
                                    ))}
                                    <DropdownMenuSeparator />

                                    {workspaceData?.activeItem &&
                                        user?.role === "owner" && (
                                            <DropdownMenuItem asChild>
                                                <Link
                                                    href={`/dashboard/${workspaceData.activeItem.slug}/tenants/${workspaceData.activeItem._id}`}
                                                    onClick={
                                                        handleNavigationClick
                                                    }
                                                >
                                                    <IoIosSettings className="mr-2 h-4 w-4" />
                                                    Manage workspace
                                                </Link>
                                            </DropdownMenuItem>
                                        )}
                                    <DropdownMenuItem asChild>
                                        <Link
                                            href="/dashboard/workspaces/new"
                                            onClick={handleNavigationClick}
                                        >
                                            <FaPlus className="mr-2 h-4 w-4" />
                                            Create new workspace
                                        </Link>
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        ) : (
                            <SidebarMenuButton size="lg">
                                <div className="flex items-center gap-2 flex-1">
                                    {logo?.src && (
                                        <img
                                            src={logo.src}
                                            alt={logo.alt}
                                            className="h-6 w-6 rounded"
                                        />
                                    )}
                                    <div className="flex flex-col gap-0.5 leading-none">
                                        <span className="text-xs text-muted-foreground">
                                            Workspace
                                        </span>
                                        <span className="font-semibold text-sm">
                                            None
                                        </span>
                                    </div>
                                </div>
                            </SidebarMenuButton>
                        )}
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarSeparator className="bg-gray-hover p-0 m-0"></SidebarSeparator>

            {/* Main navigation */}
            <SidebarContent className="h-full py-4 px-2">
                <SidebarMenu>
                    {topLevelItems.map((item: NavItem, index: number) => {
                        const children =
                            childrenMap[item.categoryKey || ""] || [];
                        const hasChildren = children.length > 0;

                        // Items with children - use DropdownMenu
                        if (hasChildren) {
                            return (
                                <DropdownMenu key={`nav-item-${index}`}>
                                    <SidebarMenuItem>
                                        <DropdownMenuTrigger asChild>
                                            <SidebarMenuButton
                                                className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                                                onMouseEnter={
                                                    !isTouch
                                                        ? () =>
                                                              handlePrefetch(
                                                                  item.href ||
                                                                      "",
                                                              )
                                                        : undefined
                                                }
                                                onTouchStart={
                                                    isTouch
                                                        ? () =>
                                                              handlePrefetch(
                                                                  item.href ||
                                                                      "",
                                                              )
                                                        : undefined
                                                }
                                            >
                                                {item.icon && (
                                                    <item.icon className="h-4 w-4" />
                                                )}
                                                <span className="flex-1 uppercase font-bold text-xs">
                                                    {item.label}
                                                </span>
                                                <ChevronDown className="ml-auto h-4 w-4" />
                                            </SidebarMenuButton>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            side={isMobile ? "bottom" : "right"}
                                            align="start"
                                            className="min-w-56"
                                        >
                                            {children
                                                .sort((a, b) => {
                                                    const getOrder = (
                                                        navOrder?: number,
                                                    ) =>
                                                        navOrder === undefined
                                                            ? Infinity
                                                            : navOrder;
                                                    return (
                                                        getOrder(a.navOrder) -
                                                        getOrder(b.navOrder)
                                                    );
                                                })
                                                .map((child, childIndex) =>
                                                    child?.href ? (
                                                        <DropdownMenuItem
                                                            asChild
                                                            key={`nav-child-${childIndex}`}
                                                        >
                                                            <Link
                                                                href={
                                                                    child.href
                                                                }
                                                                onClick={
                                                                    handleNavigationClick
                                                                }
                                                                onMouseEnter={
                                                                    !isTouch
                                                                        ? () =>
                                                                              handlePrefetch(
                                                                                  child.href!,
                                                                              )
                                                                        : undefined
                                                                }
                                                                onTouchStart={
                                                                    isTouch
                                                                        ? () =>
                                                                              handlePrefetch(
                                                                                  child.href!,
                                                                              )
                                                                        : undefined
                                                                }
                                                            >
                                                                {child.icon && (
                                                                    <child.icon className="mr-2 h-4 w-4" />
                                                                )}
                                                                {child.label}
                                                            </Link>
                                                        </DropdownMenuItem>
                                                    ) : (
                                                        <DropdownMenuItem
                                                            key={`nav-child-${childIndex}`}
                                                            onClick={() => {
                                                                child?.onClick?.();
                                                                handleNavigationClick();
                                                            }}
                                                        >
                                                            {child.icon && (
                                                                <child.icon className="mr-2 h-4 w-4" />
                                                            )}
                                                            {child.label}
                                                        </DropdownMenuItem>
                                                    ),
                                                )}
                                        </DropdownMenuContent>
                                    </SidebarMenuItem>
                                </DropdownMenu>
                            );
                        }

                        // Regular items without children
                        return item?.href ? (
                            <SidebarMenuItem
                                key={`nav-item-${index}`}
                                className="basis-auto h-full mb-1 rounded-md cursor-pointer"
                            >
                                <SidebarMenuButton
                                    asChild
                                    isActive={
                                        params?.category ==
                                            item.href.split("/")[
                                                item.href.split("/").length - 1
                                            ] ||
                                        (!params?.category &&
                                            item.label.toLowerCase() == "home")
                                    }
                                >
                                    <Link
                                        href={item.href}
                                        onClick={handleNavigationClick}
                                        onMouseEnter={
                                            !isTouch
                                                ? () =>
                                                      handlePrefetch(item.href!)
                                                : undefined
                                        }
                                        onTouchStart={
                                            isTouch
                                                ? () =>
                                                      handlePrefetch(item.href!)
                                                : undefined
                                        }
                                        className="hover:bg-gray-hover hover:text-secondary text-gray-400 tracking-wide"
                                    >
                                        {item.icon && (
                                            <item.icon className="!h-5 !w-5" />
                                        )}
                                        <span className="uppercase text-xs px-1 text-secondary">
                                            {item.label}
                                        </span>
                                    </Link>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ) : (
                            <SidebarMenuItem key={`nav-item-${index}`}>
                                <SidebarMenuButton
                                    onClick={() => item?.onClick?.()}
                                >
                                    {item.icon && (
                                        <item.icon className="h-4 w-4" />
                                    )}
                                    <span className="uppercase font-bold text-xs">
                                        {item.label}
                                    </span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        );
                    })}
                </SidebarMenu>
            </SidebarContent>

            {/* Footer with user info */}
            {user && (
                <SidebarFooter>
                    <div className="flex flex-col gap-4">
                        <div className="flex gap-2 items-center px-2">
                            <Avatar img={user?.image} name={user?.name} />
                            <div className="flex flex-col text-secondary">
                                <div className="text-sm font-medium">
                                    {user?.name?.split(" ")[0]}
                                </div>
                                <div className="text-xs text-sidebar-foreground/70">
                                    {user?.email}
                                </div>
                            </div>
                        </div>
                        <div className="px-2">
                            <LogOutButton />
                        </div>
                    </div>
                </SidebarFooter>
            )}
        </Sidebar>
    );
}

export { SideNav };
