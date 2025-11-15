"use client";

import { SolidButton } from "../buttons/GeneralButtons";
import {
    Sidebar,
    SidebarLogo,
    SidebarItems,
    SidebarItemGroup,
    SidebarItem,
    SidebarCollapse,
    Avatar,
} from "flowbite-react";
import Link from "next/link";
import { useContext, useMemo, useState } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { IoIosSettings } from "@react-icons/all-files/io/IoIosSettings";
import { FaMinus } from "@react-icons/all-files/fa/FaMinus";
import { IoIosArrowBack } from "@react-icons/all-files/io/IoIosArrowBack";
import { RiCheckboxMultipleBlankFill } from "@react-icons/all-files/ri/RiCheckboxMultipleBlankFill";
import type { FC, SVGProps } from "react";
import { LogOutButton } from "@moix197/web_auth";
import { useRouter, useParams, usePathname } from "next/navigation";
import { DashboardDataContext } from "@moix197/dashboard";
import { prefetchDashboardData, isTouchDevice } from "@moix197/helpers";
import { CollapsibleNavItem } from "./CollapsibleNavItem";

//prettier-ignore
const theme = {
    "root": {
      "base": "h-full w-full text-secondary overflow-y-auto",
      "collapsed": {
        "on": "",
        "off": ""
      },
      "inner": "flex flex-col h-full w-full !bg-primary rounded px-0 py-4 overflow-visible "
    },
    "collapse": {
      "button": "group flex w-full items-center rounded-lg p-2 text-secondary font-normal text-secondary transition duration-75 hover:bg-gray-100  cursor-pointer",
      "icon": {
        "base": "h-5 w-5 text-secondary transition duration-75 ",
        "open": {
          "off": "",
          "on": ""
        }
      },
      "label": {
        "base": "uppercase font-bold text-sm ml-3 flex-1 whitespace-nowrap text-left cursor-pointer",
        "icon": {
          "base": "h-5 w-5 transition delay-0 ease-in-out",
          "open": {
            "on": "rotate-180",
            "off": ""
          }
        }
      },
      "list": "space-y-2 py-2 pb-0"
    },
    "cta": {
      "base": "mt-6 rounded-lg bg-gray-100 p-4 dark:bg-gray-700 justify-self-end",
      "color": {
        "blue": "bg-cyan-50 dark:bg-cyan-900",
        "dark": "bg-dark-50 dark:bg-dark-900",
        "failure": "bg-red-50 dark:bg-red-900",
        "gray": "bg-alternative-50 dark:bg-alternative-900",
        "green": "bg-green-50 dark:bg-green-900",
        "light": "bg-light-50 dark:bg-light-900",
        "red": "bg-red-50 dark:bg-red-900",
        "purple": "bg-purple-50 dark:bg-purple-900",
        "success": "bg-green-50 dark:bg-green-900",
        "yellow": "bg-yellow-50 dark:bg-yellow-900",
        "warning": "bg-yellow-50 dark:bg-yellow-900"
      }
    },
    "item": {
      "base": "group flex uppercase mb-1 items-center justify-center rounded-lg p-2 text-base font-medium text-secondary hover:text-secondary hover:bg-secondary ",
      "active": "bg-gray-400 dark:bg-gray-700",
      "collapsed": {
        "insideCollapse": "group w-full pl-8 transition duration-75",
        "noIcon": "font-bold"
      },
      "content": {
        "base": "flex-1 text-xs whitespace-nowrap px-3 group-hover:text-primary dark:group-hover:text-secondary"
      },
      "icon": {
        "base": "group-hover:animate-wiggle h-5 w-5 flex-shrink-0 transition duration-75 group-hover:text-primary",
        "active": "text-gray-700"
      },
      "label": "",
      "listItem": "mb-0"
    },
    "items": {
      "base": "mt-2"
    },
    "itemGroup": {
      "base": "flex flex-col px-2 mt-3  border-t border-gray-200 pt-4 first:mt-0 first:border-t-0 first:pt-0 dark:border-gray-700"
    },
    "logo": {
      "base": "mb-5 flex items-center pl-2.5",
      "collapsed": {
        "on": "hidden",
        "off": "self-center whitespace-nowrap text-xl font-semibold "
      },
      "img": "mr-3 h-6 sm:h-7"
    }
  }

type NavItem = {
    href?: string;
    label: string;
    icon?: FC<SVGProps<SVGSVGElement>>;
    onClick?: () => void;
    navParent?: string; // Category name to nest under
    navOrder?: number; // Order within parent
    categoryKey?: string; // The config key for this nav item
};

type SideNavProps = {
    navItems: NavItem[];
    title?: string;
    workspaceData?: {
        items?: { _id: string; label: string; url: string }[];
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
};

function SideNav({
    navItems = [] as NavItem[],
    workspaceData,
    user,
    title = "",
    logo = { src: "", alt: "" },
    className = "",
    activeTenantId,
}: SideNavProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [openCollapses, setOpenCollapses] = useState<Set<string>>(new Set());
    const params = useParams();
    const pathName = usePathname();
    const { getAllItems } = useContext(DashboardDataContext);
    const router = useRouter();

    // TODO: Future Enhancement - Option 3: Smart Prefetch
    // Add the following optimizations to reduce unnecessary requests:
    // 1. Debounce prefetch calls (300ms delay) to prevent rapid-fire requests from quick mouse movements
    // 2. Detect connection speed using navigator.connection.effectiveType
    // 3. Skip prefetch on slow connections (2G, slow-3G) to save bandwidth
    // 4. Add concurrent request limiter (max 2-3 simultaneous prefetches)
    // 5. Optional: Add user preference toggle to enable/disable prefetching
    // Implementation: Create packages/base-dashboard/src/utils/prefetch.ts with debounce and connection detection utilities

    // Detect if device supports touch (mobile/tablet)
    const isTouch = isTouchDevice();

    // Prefetch dashboard data when user hovers (desktop) or touches (mobile) nav items
    const handlePrefetch = (href: string) => {
        if (!href || !activeTenantId) return;
        prefetchDashboardData(getAllItems, { href });
    };

    // Handle label click: navigate + ensure collapse is open
    const handleLabelClick = (categoryKey: string) => {
        setOpenCollapses((prev) => {
            const next = new Set(prev);
            next.add(categoryKey);
            return next;
        });
    };

    // Handle chevron click: toggle collapse only (no navigation)
    const handleChevronToggle = (categoryKey: string) => {
        setOpenCollapses((prev) => {
            const next = new Set(prev);
            if (next.has(categoryKey)) {
                next.delete(categoryKey);
            } else {
                next.add(categoryKey);
            }
            return next;
        });
    };

    const lastSegment = useMemo(
        () => pathName.split("/").filter(Boolean).pop() ?? "",
        [pathName]
    );

    return (
        <>
            <SolidButton
                onClick={() => setIsOpen(!isOpen)}
                className={`md:hidden fixed bottom-4 left-4 z-50 p-1 w-12 h-12 rounded-full transition-translate duration-500 ${
                    isOpen ? "left-[calc(100%-70px)]" : ""
                }`}
            >
                <IoIosArrowBack
                    className={`w-12 h-12 !p-0 transition-transform duration-500 ${
                        isOpen ? "" : "rotate-180"
                    }`}
                />
            </SolidButton>

            <Sidebar
                theme={theme}
                aria-label="Sidebar with logo branding example"
                className={`h-full fixed top-0 left-0 z-20 w-64 transition-transform transition-duration-300 
					 border-r-1 border-gray-600 ${className} ${
                    !isOpen ? "-translate-x-full md:translate-x-0" : ""
                }`}
            >
                {logo?.src ? (
                    <SidebarLogo href="#" img={logo.src} imgAlt={logo.alt}>
                        {title && <div>{title}</div>}
                    </SidebarLogo>
                ) : (
                    title && (
                        <div className="p-2 text-lg font-bold">{title}</div>
                    )
                )}
                <SidebarItems>
                    {workspaceData?.items?.length > 0 && (
                        <SidebarItemGroup className="!my-0">
                            <SidebarCollapse
                                icon={RiCheckboxMultipleBlankFill}
                                label="Workspaces"
                            >
                                {workspaceData?.items.map((item) => {
                                    return (
                                        <SidebarItem
                                            as={Link}
                                            key={`workspace_menu_item_${item._id}`}
                                            href={item.url}
                                            active={
                                                params?.tenantSlug ===
                                                item.label
                                                    .split(" ")
                                                    .join("-")
                                                    .toLowerCase()
                                            }
                                        >
                                            {item.label}
                                        </SidebarItem>
                                    );
                                })}
                                <SidebarItemGroup className="!my-0 !mt-4 !pt-4">
                                    {workspaceData?.activeItem && (
                                        <SidebarItem
                                            as={Link}
                                            icon={IoIosSettings}
                                            href={`/dashboard/${workspaceData?.activeItem?.slug}/manage`}
                                            active={lastSegment === "manage"}
                                        >
                                            manage workspace
                                        </SidebarItem>
                                    )}
                                    <SidebarItem
                                        as={Link}
                                        icon={FaPlus}
                                        href={`/dashboard/workspaces/new`}
                                        active={lastSegment === "new"}
                                    >
                                        create new workspace
                                    </SidebarItem>
                                </SidebarItemGroup>
                            </SidebarCollapse>
                        </SidebarItemGroup>
                    )}
                    <SidebarItemGroup>
                        {/* Organize items: top-level and nested */}
                        {(() => {
                            // Separate top-level items and children
                            const topLevelItems = navItems.filter(
                                (item) => !item.navParent
                            );
                            const childrenMap = navItems.reduce((acc, item) => {
                                if (item.navParent) {
                                    if (!acc[item.navParent]) {
                                        acc[item.navParent] = [];
                                    }
                                    acc[item.navParent].push(item);
                                }
                                return acc;
                            }, {} as Record<string, NavItem[]>);
                            return topLevelItems.map(
                                (item: NavItem, index: number) => {
                                    const children =
                                        childrenMap[item.categoryKey || ""] ||
                                        [];
                                    const hasChildren = children.length > 0;
                                    const isExpanded = openCollapses.has(
                                        item.categoryKey || ""
                                    );

                                    // If item has children, render as collapsible with dual-purpose interaction
                                    if (hasChildren) {
                                        return (
                                            <CollapsibleNavItem
                                                key={`nav-item-${index}`}
                                                icon={item?.icon}
                                                label={item.label}
                                                href={item.href || "#"}
                                                isOpen={isExpanded}
                                                onToggle={() =>
                                                    handleChevronToggle(
                                                        item.categoryKey || ""
                                                    )
                                                }
                                                onLabelClick={() =>
                                                    handleLabelClick(
                                                        item.categoryKey || ""
                                                    )
                                                }
                                                onPrefetch={() =>
                                                    handlePrefetch(
                                                        item.href || ""
                                                    )
                                                }
                                                isTouch={isTouch}
                                            >
                                                {children
                                                    .sort((a, b) => {
                                                        const getOrder = (
                                                            navOrder?: number
                                                        ) =>
                                                            navOrder ===
                                                            undefined
                                                                ? Infinity
                                                                : navOrder;
                                                        return (
                                                            getOrder(
                                                                a.navOrder
                                                            ) -
                                                            getOrder(b.navOrder)
                                                        );
                                                    })
                                                    .map((child, childIndex) =>
                                                        child?.href ? (
                                                            <SidebarItem
                                                                key={`nav-child-${childIndex}`}
                                                                as={Link}
                                                                href={
                                                                    child.href
                                                                }
                                                                className={`!cursor-pointer ml-6`}
                                                                icon={
                                                                    child?.icon
                                                                }
                                                                active={
                                                                    params?.category ==
                                                                    child.href.split(
                                                                        "/"
                                                                    )[
                                                                        child.href.split(
                                                                            "/"
                                                                        )
                                                                            .length -
                                                                            1
                                                                    ]
                                                                }
                                                                onMouseEnter={
                                                                    !isTouch
                                                                        ? () => {
                                                                              handlePrefetch(
                                                                                  child.href!
                                                                              );
                                                                              router.prefetch(
                                                                                  child.href!
                                                                              );
                                                                          }
                                                                        : undefined
                                                                }
                                                                onTouchStart={
                                                                    isTouch
                                                                        ? () => {
                                                                              handlePrefetch(
                                                                                  child.href!
                                                                              );
                                                                              router.prefetch(
                                                                                  child.href!
                                                                              );
                                                                          }
                                                                        : undefined
                                                                }
                                                            >
                                                                {child.label}
                                                            </SidebarItem>
                                                        ) : (
                                                            <SidebarItem
                                                                className={`!cursor-pointer`}
                                                                onClick={() =>
                                                                    child?.onClick?.()
                                                                }
                                                                key={`nav-child-${childIndex}`}
                                                                icon={
                                                                    child?.icon
                                                                }
                                                            >
                                                                {child.label}
                                                            </SidebarItem>
                                                        )
                                                    )}
                                            </CollapsibleNavItem>
                                        );
                                    }

                                    // Render as regular item if no children
                                    return item?.href ? (
                                        <Link
                                            href={item.href}
                                            className="mb-0"
                                            key={`nav-item-${index}`}
                                        >
                                            <SidebarItem
                                                as={"span"}
                                                className={`!cursor-pointer`}
                                                icon={item?.icon}
                                                active={
                                                    params?.category ==
                                                        item.href.split("/")[
                                                            item.href.split("/")
                                                                .length - 1
                                                        ] ||
                                                    (!params?.category &&
                                                        item.label.toLowerCase() ==
                                                            "home")
                                                }
                                                onMouseEnter={
                                                    !isTouch
                                                        ? () => {
                                                              handlePrefetch(
                                                                  item.href!
                                                              );
                                                              router.prefetch(
                                                                  item.href!
                                                              );
                                                          }
                                                        : undefined
                                                }
                                                onTouchStart={
                                                    isTouch
                                                        ? () => {
                                                              handlePrefetch(
                                                                  item.href!
                                                              );
                                                              router.prefetch(
                                                                  item.href!
                                                              );
                                                          }
                                                        : undefined
                                                }
                                            >
                                                {item.label}
                                            </SidebarItem>
                                        </Link>
                                    ) : (
                                        <SidebarItem
                                            className={`!cursor-pointer`}
                                            onClick={() => item?.onClick?.()}
                                            key={`nav-item-${index}`}
                                            icon={item?.icon}
                                        >
                                            {item.label}
                                        </SidebarItem>
                                    );
                                }
                            );
                        })()}
                    </SidebarItemGroup>
                </SidebarItems>
                {user && (
                    <div className="flex-auto gap-4 flex-grow flex flex-col justify-end">
                        {/*<div
                            className={`${
                                workspaceData?.items?.length < 1 && "px-4"
                            }`}
                        >
                            <WorkspacesSwitch
                                noItemshref="/dashboard/workspaces/new"
                                items={workspaceData?.items}
                                configItems={workspaceData?.configItems}
                                activeItem={workspaceData?.activeItem}
                                cb={workspaceData?.cb}
                            ></WorkspacesSwitch>
                        </div>*/}
                        <div className="flex gap-2 uppercase px-4">
                            <div>
                                <Avatar rounded img={user?.image}></Avatar>
                            </div>
                            <div>
                                <div className="text-sm font-medium">
                                    {user?.name?.split(" ")[0]}
                                </div>
                                <div className="text-xs font-thin">
                                    {user?.email}
                                </div>
                            </div>
                        </div>
                        <div className="w-full px-4">
                            {<LogOutButton></LogOutButton>}
                        </div>
                    </div>
                )}
            </Sidebar>
        </>
    );
}

export { SideNav };
