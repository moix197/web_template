"use client";
import React, { FC, SVGProps, useContext, useEffect, useState } from "react";
import { SideNav } from "@moix197/base-ui";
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
import { setLocalStorage } from "@moix197/helpers";

function DashboardLayoutContent({ children }: { children: React.ReactNode }) {
    const { config } = useContext(DashboardDataContext);
    const { session } = useContext(UserSessionDataContext);
    const [workspaceData, setWorkspaceData] = useState<any>(null);
    const router = useRouter();
    const { activeTenant } = useTenantData();

    useDashboardData("tenants", setWorkspaceData, false, null);

    const navItems = [
        {
            href: `/dashboard/${activeTenant?.slug}`,
            label: "Home",
            menuPosition: 0,
            icon: FaHome,
        },
        ...Object.entries(
            config as Record<
                string,
                {
                    data: {
                        hideFromNav?: boolean;
                        pluralName?: string;
                        menuPosition?: string;
                        icon?: FC<SVGProps<SVGSVGElement>>;
                    };
                }
            >
        )
            .filter(([_, value]) => !value.data.hideFromNav)
            .map(([key, value]) => {
                return {
                    href: `/dashboard/${activeTenant?.slug}/${key}`,
                    label: value.data.pluralName || key,
                    menuPosition: value?.data?.menuPosition || "",
                    icon: value?.data?.icon || undefined,
                };
            }),
    ].sort((a, b) => {
        const getOrder = (pos?: string | number) =>
            pos === undefined || pos === "" ? Infinity : Number(pos);

        return getOrder(a.menuPosition) - getOrder(b.menuPosition);
    });

    return (
        <div className="flex h-screen bg-primary">
            <SideNav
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
                        })) || [],
                    //TODO add config items and pass menu items for this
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
                title="WebApp"
            />
            <main className="md:relative w-full bg-gray-900 p-2 md:w-[calc(100%-250px)] md:left-[250px] md:p-6">
                {children}
            </main>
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
