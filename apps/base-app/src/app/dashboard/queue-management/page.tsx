"use client";

// Thin page component for the queue management dashboard. Live Redis state
// is read via `useQueuePolling` (documented exception to `useDashboardData`,
// see plans/observability-completion.md Phase 2). All presentation lives in
// `<QueueDashboard>`; the page only wires up the confirmation dialog state
// and dispatches the destructive POST.

import { useCallback, useState } from "react";
import { useNotificationActions } from "@moix197/notifications";
import { useQueuePolling } from "@/hooks/useQueuePolling";
import { QueueDashboard } from "@/components/queue/QueueDashboard";
import type { QueueActionRequest } from "@/components/queue/QueueDashboard";
import { QueueConfirmDialog } from "@/components/queue/QueueConfirmDialog";

function describeAction(req: QueueActionRequest): string {
    if (req.action === "drain") {
        return `Drain ALL waiting + delayed jobs from "${req.queueName}"? This cannot be undone.`;
    }
    if (req.action === "retry") {
        return `Retry job ${req.jobId} on "${req.queueName}"?`;
    }
    return `Remove job ${req.jobId} from "${req.queueName}"? This cannot be undone.`;
}

export default function QueueManagementPage() {
    const { data, loading, error, refetch } = useQueuePolling();
    const { showNotification } = useNotificationActions();
    const [pending, setPending] = useState<QueueActionRequest | null>(null);

    const handleAction = useCallback((req: QueueActionRequest) => {
        setPending(req);
    }, []);

    const handleCancel = useCallback(() => {
        setPending(null);
    }, []);

    const handleConfirm = useCallback(async () => {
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
            const body = await res.json().catch(() => ({
                err: true,
                message: "Unexpected response from server",
            }));
            showNotification(body);
            refetch();
        } catch (err) {
            showNotification({
                err: true,
                message: err instanceof Error ? err.message : "Network error",
            });
            refetch();
        }
    }, [pending, refetch, showNotification]);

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
                title="Confirm queue action"
                message={pending ? describeAction(pending) : ""}
                confirmLabel={pending?.action === "retry" ? "Retry" : "Confirm"}
                onConfirm={handleConfirm}
                onCancel={handleCancel}
            />
        </>
    );
}
