"use client";

// Thin page component for viewing persisted queueJobHistory records.
// Uses `useDashboardData` (standard config-driven data fetching).
// System-owner-only — client guard mirrors queue-management page;
// real security boundary is the API layer.

import { useState } from "react";
import { useDashboardData } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";

export default function QueueHistoryPage() {
    const [history, setHistory] = useState<any[]>([]);
    const { activeTenant } = useTenantData();

    useDashboardData("queueJobHistory", setHistory);

    const systemSlug = process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG;

    // Guard: only show for system tenant
    if (activeTenant?.slug && systemSlug && activeTenant.slug !== systemSlug) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 p-8">
                <p className="text-lg font-semibold text-secondary">
                    Not available for this workspace
                </p>
                <p className="text-sm text-muted-foreground text-center max-w-sm">
                    Queue job history is only available in the system workspace.
                </p>
            </div>
        );
    }

    const data = Array.isArray(history) ? history : [];

    return (
        <div className="p-6 space-y-4">
            <h1 className="text-2xl font-bold text-secondary">
                Queue Job History
            </h1>
            <p className="text-sm text-muted-foreground">
                Historical records of completed, failed, and throttled queue jobs.
                Records are automatically removed after 14 days.
            </p>

            {data.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                    No job history records found.
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b text-left text-muted-foreground">
                                <th className="py-2 px-3">Job ID</th>
                                <th className="py-2 px-3">Queue</th>
                                <th className="py-2 px-3">Status</th>
                                <th className="py-2 px-3">Duration (ms)</th>
                                <th className="py-2 px-3">Error</th>
                                <th className="py-2 px-3">Completed At</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((record: any) => (
                                <tr
                                    key={record._id}
                                    className="border-b hover:bg-secondary/5"
                                >
                                    <td className="py-2 px-3 font-mono text-xs">
                                        {record.jobId}
                                    </td>
                                    <td className="py-2 px-3">
                                        {record.queueName}
                                    </td>
                                    <td className="py-2 px-3">
                                        <span
                                            className={`px-2 py-0.5 rounded text-xs font-medium ${
                                                record.status === "completed"
                                                    ? "bg-green-100 text-green-800"
                                                    : record.status === "failed"
                                                      ? "bg-red-100 text-red-800"
                                                      : "bg-yellow-100 text-yellow-800"
                                            }`}
                                        >
                                            {record.status}
                                        </span>
                                    </td>
                                    <td className="py-2 px-3">
                                        {record.durationMs ?? "-"}
                                    </td>
                                    <td className="py-2 px-3 max-w-xs truncate">
                                        {record.error || "-"}
                                    </td>
                                    <td className="py-2 px-3 text-xs">
                                        {record.completedAt
                                            ? new Date(
                                                  record.completedAt,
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
