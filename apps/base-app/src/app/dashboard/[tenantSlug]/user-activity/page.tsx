"use client";

// Thin page component for viewing persisted userActivity records.
// Uses `useDashboardData` (standard config-driven data fetching).
// System-owner-only — client guard mirrors queue-history page;
// real security boundary is the API layer.

import { useState } from "react";
import { useDashboardData } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";

export default function UserActivityPage() {
    const [activity, setActivity] = useState<any[]>([]);
    const { activeTenant } = useTenantData();

    useDashboardData("userActivity", setActivity);

    const systemSlug = process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG;

    // Guard: only show for system tenant
    if (activeTenant?.slug && systemSlug && activeTenant.slug !== systemSlug) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 p-8">
                <p className="text-lg font-semibold text-secondary">
                    Not available for this workspace
                </p>
                <p className="text-sm text-muted-foreground text-center max-w-sm">
                    User activity is only available in the system workspace.
                </p>
            </div>
        );
    }

    const data = Array.isArray(activity) ? activity : [];

    return (
        <div className="p-6 space-y-4">
            <h1 className="text-2xl font-bold text-secondary">
                User Activity
            </h1>
            <p className="text-sm text-muted-foreground">
                Records of API write operations across the platform.
                Records are automatically removed after 90 days.
            </p>

            {data.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                    No user activity records found.
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b text-left text-muted-foreground">
                                <th className="py-2 px-3">Category</th>
                                <th className="py-2 px-3">Action</th>
                                <th className="py-2 px-3">Source</th>
                                <th className="py-2 px-3">User Tenant</th>
                                <th className="py-2 px-3">Duration (ms)</th>
                                <th className="py-2 px-3">Request ID</th>
                                <th className="py-2 px-3">Recorded At</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((record: any) => (
                                <tr
                                    key={record._id}
                                    className="border-b hover:bg-secondary/5"
                                >
                                    <td className="py-2 px-3">
                                        {record.category}
                                    </td>
                                    <td className="py-2 px-3">
                                        <span
                                            className={`px-2 py-0.5 rounded text-xs font-medium ${
                                                record.action === "create"
                                                    ? "bg-green-100 text-green-800"
                                                    : record.action === "delete"
                                                      ? "bg-red-100 text-red-800"
                                                      : "bg-blue-100 text-blue-800"
                                            }`}
                                        >
                                            {record.action}
                                        </span>
                                    </td>
                                    <td className="py-2 px-3">
                                        {record.source}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-xs">
                                        {record.userTenantId ?? "-"}
                                    </td>
                                    <td className="py-2 px-3">
                                        {record.durationMs ?? "-"}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-xs max-w-[120px] truncate">
                                        {record.requestId ?? "-"}
                                    </td>
                                    <td className="py-2 px-3 text-xs">
                                        {record.recordedAt
                                            ? new Date(
                                                  record.recordedAt,
                                              ).toLocaleString()
                                            : "-"}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
