"use client";

import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuItem,
    SidebarMenuButton,
    SidebarMenuSkeleton,
    SidebarSeparator,
} from "../ui/sidebar";
import { Skeleton } from "../ui/skeleton";

interface SideNavSkeletonProps {
    className?: string;
    title?: string;
}

function SideNavSkeleton({ className = "", title }: SideNavSkeletonProps) {
    return (
        <Sidebar className={`h-full bg-primary border-gray-hover ${className}`}>
            {/* Header skeleton - matches SideNav header */}
            <SidebarHeader>
                {title && (
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <SidebarMenuButton
                                size="lg"
                                className="pointer-events-none"
                            >
                                <div className="flex flex-col gap-0.5 leading-none">
                                    <span className="font-semibold text-base uppercase">
                                        {title}
                                    </span>
                                </div>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    </SidebarMenu>
                )}
                {/* Workspace switcher skeleton */}
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton
                            size="lg"
                            className="pointer-events-none"
                        >
                            <div className="flex items-center gap-2 flex-1">
                                <Skeleton className="h-6 w-6 rounded" />
                                <div className="flex flex-col gap-1">
                                    <Skeleton className="h-3 w-20" />
                                    <Skeleton className="h-4 w-28" />
                                </div>
                            </div>
                            <Skeleton className="h-4 w-4" />
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            <SidebarSeparator className="bg-gray-hover p-0 m-0" />

            {/* Navigation skeleton - 7 items with icons */}
            <SidebarContent className="h-full py-4 px-2">
                <SidebarMenu>
                    {[...Array(7)].map((_, i) => (
                        <SidebarMenuSkeleton key={i} showIcon />
                    ))}
                </SidebarMenu>
            </SidebarContent>

            {/* Footer skeleton - user info */}
            <SidebarFooter>
                <div className="flex flex-col gap-4">
                    <div className="flex gap-2 items-center px-2">
                        <Skeleton className="h-10 w-10 rounded-full" />
                        <div className="flex flex-col gap-1">
                            <Skeleton className="h-4 w-20" />
                            <Skeleton className="h-3 w-32" />
                        </div>
                    </div>
                    <div className="px-2">
                        <Skeleton className="h-9 w-full rounded-md" />
                    </div>
                </div>
            </SidebarFooter>
        </Sidebar>
    );
}

export { SideNavSkeleton };
