"use client";

import { Skeleton } from "@moix197/base-ui";

interface WidgetSkeletonProps {
    variant: "list" | "stat" | "table";
    rows?: number;
}

function ListSkeletonContent({ rows = 4 }: { rows: number }) {
    return (
        <div className="space-y-4 py-2">
            {Array.from({ length: rows }).map((_, i) => (
                <div key={i} className="flex items-center justify-between">
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-4 w-3/4" />
                        <Skeleton className="h-3 w-1/2" />
                    </div>
                    <Skeleton className="h-4 w-12" />
                </div>
            ))}
        </div>
    );
}

function StatSkeletonContent() {
    return (
        <div className="py-0">
            <div className="flex items-center justify-between">
                <div className="flex-1">
                    <Skeleton className="h-20 w-40" />
                    <Skeleton className="h-3 w-24 mt-2" />
                </div>
                <Skeleton className="h-10 w-10 rounded-full" />
            </div>
        </div>
    );
}

function TableSkeletonContent({ rows = 3 }: { rows: number }) {
    return (
        <div className="py-2">
            <div className="flex gap-4 mb-3 border-b border-gray-200 dark:border-gray-700 pb-2">
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="h-4 w-1/4" />
            </div>
            <div className="space-y-3">
                {Array.from({ length: rows }).map((_, i) => (
                    <div key={i} className="flex gap-4">
                        <Skeleton className="h-4 w-1/4" />
                        <Skeleton className="h-4 w-1/4" />
                        <Skeleton className="h-4 w-1/4" />
                    </div>
                ))}
            </div>
        </div>
    );
}

export function WidgetSkeleton({ variant, rows }: WidgetSkeletonProps) {
    switch (variant) {
        case "list":
            return <ListSkeletonContent rows={rows ?? 4} />;
        case "stat":
            return <StatSkeletonContent />;
        case "table":
            return <TableSkeletonContent rows={rows ?? 3} />;
    }
}
