"use client";

// Thin page component for the queue management dashboard. Live Redis state
// is read via `useQueuePolling` (documented exception to `useDashboardData`,
// see plans/observability-completion.md Phase 2). All presentation lives in
// `<QueueDashboard>`; the page only wires up the confirmation dialog state
// and dispatches the destructive POST.
//
// This page is system-owner-only. It lives under [tenantSlug] so tenant
// resolution works natively. A client-side guard prevents non-system tenants
// from seeing the dashboard — the real security boundary is the API layer
// (requireUserWithRole with allowedSystemRoles: ["owner"]).

import { useState } from "react";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { useQueuePolling } from "@/hooks/useQueuePolling";
import { QueueDashboard } from "@/components/queue/QueueDashboard";
import type { QueueActionRequest } from "@/components/queue/QueueDashboard";
import { QueueConfirmDialog } from "@/components/queue/QueueConfirmDialog";
import { useTenantData } from "@moix197/workspaces";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";

function describeAction(req: QueueActionRequest, locale: "en" | "es"): string {
    if (req.action === "drain") {
        return interpolate(uiStrings.queue.drainConfirm[locale], { queueName: req.queueName });
    }
    if (req.action === "retry") {
        return interpolate(uiStrings.queue.retryConfirm[locale], { jobId: req.jobId ?? "", queueName: req.queueName });
    }
    return interpolate(uiStrings.queue.removeConfirm[locale], { jobId: req.jobId ?? "", queueName: req.queueName });
}

export default function QueueManagementPage() {
    const { data, loading, error, refetch } = useQueuePolling();
    const { showNotification } = useNotificationActions();
    const [pending, setPending] = useState<QueueActionRequest | null>(null);
    const { activeTenant } = useTenantData();
    const { locale } = useLocale();

    const systemSlug = process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG;

    // Guard: if activeTenant has resolved AND it is not the system tenant, show
    // a notice instead of the dashboard. Do NOT block while activeTenant is
    // still undefined (still loading) — that would flash the guard on every
    // page load. The real security boundary is the API layer.
    if (activeTenant?.slug && systemSlug && activeTenant.slug !== systemSlug) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 p-8">
                <p className="text-lg font-semibold text-secondary">
                    {uiStrings.queue.notAvailableForWorkspace[locale]}
                </p>
                <p className="text-sm text-muted-foreground text-center max-w-sm">
                    {uiStrings.queue.systemWorkspaceOnly[locale]}
                </p>
            </div>
        );
    }

    const handleAction = (req: QueueActionRequest) => {
        setPending(req);
    };

    const handleCancel = () => {
        setPending(null);
    };

    const handleConfirm = async () => {
        if (!pending) return;
        const req = pending;
        setPending(null);
        try {
            const res = await fetch(`/api/admin/queue/${req.action}`, {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    confirm: true,
                    queueName: req.queueName,
                    ...(req.jobId ? { jobId: req.jobId } : {}),
                }),
            });
            const body: unknown = await res.json().catch(() => ({
                err: true,
                message: "Unexpected response from server",
            }));
            showNotification(notificationFromResponse(body));
            refetch();
        } catch (err) {
            showNotification({
                err: true,
                message: err instanceof Error ? err.message : "Network error",
            });
            refetch();
        }
    };

    return (
        <>
            <QueueDashboard
                data={data}
                loading={loading}
                error={error}
                onAction={handleAction}
                onRefresh={refetch}
            />
            <QueueConfirmDialog
                open={pending !== null}
                title={uiStrings.queue.confirmQueueAction[locale]}
                message={pending ? describeAction(pending, locale) : ""}
                confirmLabel={pending?.action === "retry" ? uiStrings.queue.retryJob[locale] : uiStrings.confirmDialog.confirm[locale]}
                onConfirm={handleConfirm}
                onCancel={handleCancel}
            />
        </>
    );
}
