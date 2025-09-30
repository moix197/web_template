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
import { useMemo, useState } from "react";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { IoIosSettings } from "@react-icons/all-files/io/IoIosSettings";
import { FaMinus } from "@react-icons/all-files/fa/FaMinus";
import { IoIosArrowBack } from "@react-icons/all-files/io/IoIosArrowBack";
import { RiCheckboxMultipleBlankFill } from "@react-icons/all-files/ri/RiCheckboxMultipleBlankFill";
import type { FC, SVGProps } from "react";
import { WorkspacesSwitch } from "@moix197/workspaces";
import { LogOutButton } from "@moix197/web_auth";
import { useParams, usePathname } from "next/navigation";

//prettier-ignore
const theme = {
    "root": {
      "base": "h-full w-full overflow-visible",
      "collapsed": {
        "on": "",
        "off": ""
      },
      "inner": "flex flex-col h-full w-full bg-gray-800 rounded px-0 py-4 dark:bg-gray-800 overflow-visible"
    },
    "collapse": {
      "button": "group flex w-full items-center rounded-lg p-2 text-base font-normal text-gray-900 transition duration-75 hover:bg-gray-100 dark:text-white dark:hover:bg-gray-700 cursor-pointer",
      "icon": {
        "base": "h-5 w-5 text-gray-500 transition duration-75 group-hover:text-gray-900 dark:text-gray-400 dark:group-hover:text-white",
        "open": {
          "off": "",
          "on": "text-gray-900"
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
      "base": "group flex uppercase mb-1 items-center justify-center rounded-lg p-2 text-base font-medium text-secondary hover:bg-gray-900 dark:text-white dark:hover:bg-gray-700",
      "active": "bg-gray-400 dark:bg-gray-700",
      "collapsed": {
        "insideCollapse": "group w-full pl-8 transition duration-75",
        "noIcon": "font-bold"
      },
      "content": {
        "base": "flex-1 text-xs whitespace-nowrap px-3"
      },
      "icon": {
        "base": "group-hover:animate-wiggle h-5 w-5 flex-shrink-0 text-gray-500 transition duration-75 group-hover:text-gray-900 dark:text-gray-400 dark:group-hover:text-white",
        "active": "text-gray-700 dark:text-gray-100"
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
        "off": "self-center whitespace-nowrap text-xl font-semibold dark:text-white"
      },
      "img": "mr-3 h-6 sm:h-7"
    }
  }

type NavItem = {
    href?: string;
    label: string;
    icon?: FC<SVGProps<SVGSVGElement>>;
    onClick?: () => void;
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
        role: string;
        image: string;
    };
    logo?: {
        src: string;
        alt: string;
    };
    className?: string;
};

function SideNav({
    navItems = [] as NavItem[],
    workspaceData,
    user,
    title = "",
    logo = { src: "", alt: "" },
    className = "",
}: SideNavProps) {
    const [isOpen, setIsOpen] = useState(false);
    const params = useParams();
    const pathName = usePathname();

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
                className={`h-full fixed top-0 left-0 z-20 w-64 bg-gray-50 transition-transform transition-duration-300 dark:bg-gray-800
					 rounded  ${className} ${!isOpen ? "-translate-x-full md:translate-x-0" : ""}`}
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
                        {navItems.map((item: NavItem, index: number) =>
                            item?.href ? (
                                <SidebarItem
                                    as={Link}
                                    href={item.href}
                                    key={`nav-item-${index}`}
                                    className={`!cursor-pointer`}
                                    icon={item?.icon}
                                    active={
                                        params?.category ==
                                            item.href.split("/")[
                                                item.href.split("/").length - 1
                                            ] ||
                                        (!params?.category &&
                                            item.label.toLowerCase() == "home")
                                    }
                                >
                                    {item.label}
                                </SidebarItem>
                            ) : (
                                <SidebarItem
                                    className={`!cursor-pointer`}
                                    onClick={() => item?.onClick?.()}
                                    key={`nav-item-${index}`}
                                    icon={item?.icon}
                                >
                                    {item.label}
                                </SidebarItem>
                            )
                        )}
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
                                <Avatar rounded img={user.image}></Avatar>
                            </div>
                            <div>
                                <div className="text-sm font-medium">
                                    {user.name.split(" ")[0]}
                                </div>
                                <div className="text-xs font-thin">
                                    {user.role}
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
