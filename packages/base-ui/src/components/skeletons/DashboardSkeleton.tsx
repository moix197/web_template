"use client";

import { Card } from "../ui/card";
import { uiStrings, useLocale } from "@moix197/i18n";

/**
 * DashboardSkeleton - Loading skeleton for dashboard
 * Shows while configs are being fetched
 * Uses Flowbite skeleton components for consistency
 */
function DashboardSkeleton() {
    const { locale } = useLocale();
    return (
        <div
            className="min-h-screen bg-primary"
            role="status"
            aria-label={uiStrings.nav.loadingWorkspace[locale]}
        >
            {/* TopBar Skeleton */}
            <div className="h-16 bg-primary border-b border-gray-200 dark:border-gray-700">
                <div className="flex items-center justify-between h-full px-4">
                    <div className="h-8 w-48 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                    <div className="flex gap-4">
                        <div className="h-8 w-8 bg-gray-300 dark:bg-gray-700 rounded-full animate-pulse" />
                        <div className="h-8 w-8 bg-gray-300 dark:bg-gray-700 rounded-full animate-pulse" />
                    </div>
                </div>
            </div>

            {/* Main Content Skeleton */}
            <div className="p-2 md:p-6">
                {/* Category Section 1 - Most items */}
                <div className="mb-8">
                    {/* Category Header */}
                    <div className="flex justify-between items-center mb-4">
                        <div className="flex items-center gap-2">
                            <div className="h-6 w-6 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                            <div className="h-6 w-32 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                        </div>
                        <div className="h-10 w-32 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                    </div>

                    {/* List Items */}
                    <div className="space-y-4">
                        {[...Array(5)].map((_, i) => (
                            <Card key={i} className="animate-pulse">
                                <div className="flex items-center justify-between">
                                    <div className="flex-1">
                                        <div className="h-5 w-3/4 bg-gray-300 dark:bg-gray-700 rounded mb-2" />
                                        <div className="h-4 w-1/2 bg-gray-200 dark:bg-gray-600 rounded" />
                                    </div>
                                    <div className="h-8 w-8 bg-gray-300 dark:bg-gray-700 rounded" />
                                </div>
                            </Card>
                        ))}
                    </div>
                </div>

                {/* Category Section 2 - Medium items */}
                <div className="mb-8">
                    {/* Category Header */}
                    <div className="flex justify-between items-center mb-4">
                        <div className="flex items-center gap-2">
                            <div className="h-6 w-6 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                            <div className="h-6 w-32 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                        </div>
                        <div className="h-10 w-32 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                    </div>

                    {/* List Items */}
                    <div className="space-y-4">
                        {[...Array(3)].map((_, i) => (
                            <Card key={i} className="animate-pulse">
                                <div className="flex items-center justify-between">
                                    <div className="flex-1">
                                        <div className="h-5 w-3/4 bg-gray-300 dark:bg-gray-700 rounded mb-2" />
                                        <div className="h-4 w-1/2 bg-gray-200 dark:bg-gray-600 rounded" />
                                    </div>
                                    <div className="h-8 w-8 bg-gray-300 dark:bg-gray-700 rounded" />
                                </div>
                            </Card>
                        ))}
                    </div>
                </div>

                {/* Category Section 3 - Few items */}
                <div className="mb-8">
                    {/* Category Header */}
                    <div className="flex justify-between items-center mb-4">
                        <div className="flex items-center gap-2">
                            <div className="h-6 w-6 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                            <div className="h-6 w-32 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                        </div>
                        <div className="h-10 w-32 bg-gray-300 dark:bg-gray-700 rounded animate-pulse" />
                    </div>

                    {/* List Items */}
                    <div className="space-y-4">
                        {[...Array(2)].map((_, i) => (
                            <Card key={i} className="animate-pulse">
                                <div className="flex items-center justify-between">
                                    <div className="flex-1">
                                        <div className="h-5 w-3/4 bg-gray-300 dark:bg-gray-700 rounded mb-2" />
                                        <div className="h-4 w-1/2 bg-gray-200 dark:bg-gray-600 rounded" />
                                    </div>
                                    <div className="h-8 w-8 bg-gray-300 dark:bg-gray-700 rounded" />
                                </div>
                            </Card>
                        ))}
                    </div>
                </div>
            </div>

            {/* Screen reader text */}
            <span className="sr-only">Loading workspace data...</span>
        </div>
    );
}

export { DashboardSkeleton };
