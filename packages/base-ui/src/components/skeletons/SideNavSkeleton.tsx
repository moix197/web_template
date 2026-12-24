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
} from "../ui/sidebar";
import { Skeleton } from "../ui/skeleton";

interface SideNavSkeletonProps {
    className?: string;
    title?: string;
}

function SideNavSkeleton({ className = "", title }: SideNavSkeletonProps) {
    return (
        <Sidebar className={`h-full border-sidebar-border ${className}`}>
            {/* Header skeleton - matches SideNav header */}
            <SidebarHeader className="pb-0">
                {title && (
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <SidebarMenuButton
                                size="lg"
                                className="pointer-events-none"
                            >
                                <div className="flex flex-col gap-0.5 leading-none">
                                    <span className="font-semibold text-sidebar-foreground tracking-tight">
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
                            <div className="flex items-center gap-2.5 flex-1">
                                <Skeleton className="h-8 w-8 rounded-md" />
                                <div className="flex flex-col gap-1">
                                    <Skeleton className="h-2.5 w-16" />
                                    <Skeleton className="h-4 w-28" />
                                </div>
                            </div>
                            <Skeleton className="h-4 w-4 shrink-0" />
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            {/* Gradient separator */}
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-sidebar-border to-transparent" />

            {/* Navigation skeleton - 7 items with icons */}
            <SidebarContent className="h-full py-3 px-2">
                <SidebarMenu className="gap-0.5">
                    {Array.from({ length: 7 }).map((_, i) => (
                        <SidebarMenuSkeleton key={i} showIcon />
                    ))}
                </SidebarMenu>
            </SidebarContent>

            {/* Footer skeleton - user info */}
            <SidebarFooter className="border-t border-sidebar-border">
                <div className="flex flex-col gap-3">
                    <div className="flex gap-2.5 items-center px-1">
                        <Skeleton className="h-10 w-10 rounded-full ring-2 ring-sidebar-border" />
                        <div className="flex flex-col gap-1 flex-1 min-w-0">
                            <Skeleton className="h-3.5 w-20" />
                            <Skeleton className="h-2.5 w-32" />
                        </div>
                    </div>
                    <div className="px-1">
                        <Skeleton className="h-9 w-full rounded-md" />
                    </div>
                </div>
            </SidebarFooter>
        </Sidebar>
    );
}

export { SideNavSkeleton };
