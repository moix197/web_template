"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SanitizedJobSummary } from "@moix197/queue";

/**
 * Custom polling hook for the queue management dashboard.
 *
 * Documented exception to the `useDashboardData` invariant — the queue
 * dashboard reads live Redis state, which is not a config-driven MongoDB
 * category. See `plans/observability-completion.md` Phase 2 for the
 * justification.
 *
 * Behavior:
 * - Polls `/api/admin/queue` every `POLL_INTERVAL_MS` while the document is
 *   visible.
 * - On `visibilitychange` to hidden, pauses polling. On restore, fetches
 *   immediately and resumes the interval.
 * - Network errors update `error` state but do NOT throw — the dashboard
 *   degrades to a stale-data display rather than an exception boundary.
 * - `refetch()` triggers an immediate fetch regardless of timer state.
 */

const POLL_INTERVAL_MS = 5000;
const QUEUE_ENDPOINT = "/api/admin/queue";

export interface QueuePollingData {
    queues: SanitizedJobSummary[];
    activeCount: number;
    available: boolean;
    queueNames: readonly string[];
}

export interface UseQueuePollingResult {
    data: QueuePollingData | null;
    loading: boolean;
    error: string | null;
    refetch: () => void;
}

export function useQueuePolling(): UseQueuePollingResult {
    const [data, setData] = useState<QueuePollingData | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    // Use a ref so the polling effect can call the latest fetcher without
    // re-subscribing the interval on every re-render.
    const mountedRef = useRef<boolean>(true);

    const fetchOnce = useCallback(async () => {
        try {
            const res = await fetch(QUEUE_ENDPOINT, {
                method: "GET",
                credentials: "include",
                cache: "no-store",
            });
            if (!res.ok) {
                throw new Error(`Queue request failed: ${res.status}`);
            }
            const json = await res.json();
            if (!mountedRef.current) return;
            // apiHandler envelope: { result: {...}, err?: boolean, message?: string }
            if (json?.err) {
                setError(String(json.message ?? "Queue request failed"));
            } else {
                const result = (json?.result ?? json) as QueuePollingData;
                setData(result);
                setError(null);
            }
        } catch (e) {
            if (!mountedRef.current) return;
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            if (mountedRef.current) setLoading(false);
        }
    }, []);

    const refetch = useCallback(() => {
        setLoading(true);
        void fetchOnce();
    }, [fetchOnce]);

    useEffect(() => {
        mountedRef.current = true;
        let intervalId: ReturnType<typeof setInterval> | null = null;

        const startInterval = () => {
            if (intervalId !== null) return;
            intervalId = setInterval(() => {
                void fetchOnce();
            }, POLL_INTERVAL_MS);
        };

        const stopInterval = () => {
            if (intervalId !== null) {
                clearInterval(intervalId);
                intervalId = null;
            }
        };

        const handleVisibility = () => {
            if (typeof document === "undefined") return;
            if (document.hidden) {
                stopInterval();
            } else {
                // Fresh fetch on resume, then resume polling cadence.
                void fetchOnce();
                startInterval();
            }
        };

        // Initial fetch + start polling.
        void fetchOnce();
        startInterval();

        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", handleVisibility);
        }

        return () => {
            mountedRef.current = false;
            stopInterval();
            if (typeof document !== "undefined") {
                document.removeEventListener(
                    "visibilitychange",
                    handleVisibility,
                );
            }
        };
    }, [fetchOnce]);

    return { data, loading, error, refetch };
}
