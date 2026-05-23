/**
 * Client-side event tracking utility.
 *
 * Batches events in a module-level array and flushes them to
 * `/api/analytics/track` periodically (every 5 seconds) or when
 * the page becomes hidden (with `keepalive: true` so the request
 * survives tab close).
 *
 * Does NOT accept `source`, `tenantId`, or `userTenantId` — those
 * are always set server-side. Network errors are silently swallowed.
 *
 * SSR-safe: all browser API access is guarded behind
 * `typeof window !== "undefined"`.
 */

interface TrackEventPayload {
    name: string;
    action?: string;
    props?: Record<string, unknown>;
}

const BATCH_SIZE = 10;
const FLUSH_INTERVAL_MS = 5_000;
const ENDPOINT = "/api/analytics/track";

const batch: TrackEventPayload[] = [];
let flushTimer: ReturnType<typeof setInterval> | null = null;

/** Send accumulated events to the server. */
function flush(useKeepalive = false): void {
    if (batch.length === 0) return;

    const events = batch.splice(0, batch.length);

    try {
        fetch(ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ events }),
            ...(useKeepalive ? { keepalive: true } : {}),
        }).catch(() => {
            // Silent failure — network errors swallowed
        });
    } catch {
        // Silent failure — synchronous errors swallowed
    }
}

function startFlushTimer(): void {
    if (flushTimer !== null) return;
    flushTimer = setInterval(() => flush(false), FLUSH_INTERVAL_MS);
}

function handleVisibilityChange(): void {
    if (document.visibilityState === "hidden") {
        flush(true);
    }
}

/** One-time listener registration. */
let listenersRegistered = false;

function ensureListeners(): void {
    if (listenersRegistered) return;
    if (typeof window === "undefined") return;

    document.addEventListener("visibilitychange", handleVisibilityChange);
    startFlushTimer();
    listenersRegistered = true;
}

/**
 * Track a client-side event.
 *
 * @param name   Event name / category (e.g. "button_click")
 * @param action Optional action string (e.g. "create")
 * @param props  Optional metadata
 */
export function trackEvent(
    name: string,
    action?: string,
    props?: Record<string, unknown>,
): void {
    if (typeof window === "undefined") return;

    ensureListeners();

    batch.push({ name, ...(action ? { action } : {}), ...(props ? { props } : {}) });

    if (batch.length >= BATCH_SIZE) {
        flush(false);
    }
}

/**
 * Exposed for tests only — resets module state.
 * @internal
 */
export function _resetForTesting(): void {
    batch.length = 0;
    if (flushTimer !== null) {
        clearInterval(flushTimer);
        flushTimer = null;
    }
    listenersRegistered = false;
}

/**
 * Exposed for tests — returns the current batch reference.
 * @internal
 */
export function _getBatch(): TrackEventPayload[] {
    return batch;
}
