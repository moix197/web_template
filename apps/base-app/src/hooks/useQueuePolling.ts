"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SanitizedJobSummary } from "@moix197/queue";
import { readProperty } from "@moix197/helpers";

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

type PollOutcome =
    | { kind: "data"; data: QueuePollingData }
    | { kind: "error"; message: string };

async function requestQueue(): Promise<PollOutcome> {
    try {
        const res = await fetch(QUEUE_ENDPOINT, {
            method: "GET",
            credentials: "include",
            cache: "no-store",
        });
        if (!res.ok) {
            throw new Error(`Queue request failed: ${res.status}`);
        }
        const json: unknown = await res.json();
        // apiHandler envelope: { result: {...}, err?: boolean, message?: string }
        if (readProperty(json, "err")) {
            return {
                kind: "error",
                message: String(readProperty(json, "message") ?? "Queue request failed"),
            };
        }
        // Unchecked: server JSON from the admin queue route, handed to the dashboard as declared.
        return { kind: "data", data: (readProperty(json, "result") ?? json) as QueuePollingData };
    } catch (e) {
        return {
            kind: "error",
            message: e instanceof Error ? e.message : String(e),
        };
    }
}

export function useQueuePolling(): UseQueuePollingResult {
    const [data, setData] = useState<QueuePollingData | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    // Use a ref so the polling effect can call the latest fetcher without
    // re-subscribing the interval on every re-render.
    const mountedRef = useRef<boolean>(true);

    const applyOutcome = useCallback((outcome: PollOutcome) => {
        if (!mountedRef.current) return;
        if (outcome.kind === "data") {
            setData(outcome.data);
            setError(null);
        } else {
            setError(outcome.message);
        }
        setLoading(false);
    }, []);

    const fetchOnce = useCallback(
        () => requestQueue().then(applyOutcome),
        [applyOutcome],
    );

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
