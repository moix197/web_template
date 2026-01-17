"use client";

import { Skeleton } from "../ui/skeleton";
import { ListSkeleton } from "./ListSekeleton";

interface ContentAreaSkeletonProps {
    className?: string;
}

function ContentAreaSkeleton({ className = "" }: ContentAreaSkeletonProps) {
    return (
        <div className={className}>
            {/* TopBar skeleton - matches TopBar structure */}
            <div className="sticky top-0 z-10 w-full bg-primary border-b border-gray-700 px-4 md:px-6 py-3 flex items-center justify-between">
                {/* Left side - breadcrumb placeholder */}
                <div className="flex items-center gap-2">
                    <Skeleton className="h-5 w-24 hidden md:block" />
                </div>

                {/* Right side - action buttons */}
                <div className="flex items-center gap-3">
                    {/* Theme toggle */}
                    <Skeleton className="h-9 w-9 rounded" />
                    {/* Command palette button (desktop) */}
                    <Skeleton className="h-9 w-9 rounded hidden md:block" />
                    {/* Notification bell */}
                    <Skeleton className="h-9 w-9 rounded-full" />
                    {/* Mobile hamburger */}
                    <Skeleton className="h-9 w-9 rounded md:hidden" />
                </div>
            </div>

            {/* Content area skeleton */}
            <div className="p-2 md:p-6">
                <ListSkeleton />
            </div>
        </div>
    );
}

export { ContentAreaSkeleton };
