/**
 * Circuit breaker — server-only.
 *
 * State machine:
 *   closed → open  (after N consecutive failures)
 *   open   → half-open (after cooldown elapses)
 *   half-open → closed (on success) | open (on failure)
 *
 * Env vars (read once at module init):
 *   CIRCUIT_BREAKER_FAILURE_THRESHOLD  (parseInt, default 5)
 *   CIRCUIT_BREAKER_COOLDOWN_MS        (parseInt, default 30000)
 *   OBSERVABILITY_WRITE_TIMEOUT_MS     (parseInt, default 3000)
 *   OBSERVABILITY_WRITES_ENABLED       (default "true") — kill switch
 */

const FAILURE_THRESHOLD = parseInt(
    process.env.CIRCUIT_BREAKER_FAILURE_THRESHOLD ?? "5",
    10,
);
const COOLDOWN_MS = parseInt(
    process.env.CIRCUIT_BREAKER_COOLDOWN_MS ?? "30000",
    10,
);
const WRITE_TIMEOUT_MS = parseInt(
    process.env.OBSERVABILITY_WRITE_TIMEOUT_MS ?? "3000",
    10,
);

type CircuitState = "closed" | "open" | "half-open";

/** Thrown when the breaker is open and the cooldown has not elapsed. */
export class CircuitOpenError extends Error {
    override name = "CircuitOpenError";
    constructor() {
        super("Circuit breaker is open");
    }
}

// ---------- Module-level state ----------
let state: CircuitState = "closed";
let failureCount = 0;
let lastTransitionAt: number | null = null;

// ---------- Internal helpers ----------

function transitionTo(next: CircuitState): void {
    state = next;
    lastTransitionAt = Date.now();
}

function recordFailure(): void {
    failureCount += 1;
    if (failureCount >= FAILURE_THRESHOLD) {
        transitionTo("open");
    }
}

function recordSuccess(): void {
    if (state === "half-open") {
        state = "closed";
        failureCount = 0;
        lastTransitionAt = Date.now();
    }
}

function cooldownElapsed(): boolean {
    if (lastTransitionAt === null) return false;
    return Date.now() - lastTransitionAt >= COOLDOWN_MS;
}

// ---------- Public API ----------

/**
 * Execute `fn` through the circuit breaker.
 *
 * - Kill switch: if OBSERVABILITY_WRITES_ENABLED !== "true", returns immediately.
 * - Throws CircuitOpenError if the breaker is open and cooldown has not elapsed.
 * - Races fn() against OBSERVABILITY_WRITE_TIMEOUT_MS; a timeout counts as failure.
 */
export async function execute(fn: () => Promise<void>): Promise<void> {
    if ((process.env.OBSERVABILITY_WRITES_ENABLED ?? "true") !== "true") {
        return;
    }

    if (state === "open") {
        if (cooldownElapsed()) {
            transitionTo("half-open");
        } else {
            throw new CircuitOpenError();
        }
    }

    // Race fn() against a timeout
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<void>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
            reject(new Error("Circuit breaker: write timeout"));
        }, WRITE_TIMEOUT_MS);
    });

    // We intentionally do NOT await fn() separately — Promise.race handles it.
    // If the timeout wins, fn()'s eventual settlement is silently discarded
    // (no double-emit, no unhandled-rejection needed because we never attach
    // an unhandled rejection listener to the fn() promise branch).
    const fnPromise = fn();

    try {
        await Promise.race([fnPromise, timeoutPromise]);
        clearTimeout(timeoutHandle);
        recordSuccess();
    } catch (err) {
        clearTimeout(timeoutHandle);
        recordFailure();
        throw err;
    }
}

/**
 * Read current breaker state.  Never throws.
 */
export function getState(): {
    state: CircuitState;
    failureCount: number;
    lastTransitionAt: number | null;
} {
    return { state, failureCount, lastTransitionAt };
}

/**
 * Reset all module-level state to initial values.
 * Only safe to call from tests — do NOT call in production code.
 */
export function resetForTesting(): void {
    state = "closed";
    failureCount = 0;
    lastTransitionAt = null;
}

/** Namespace object re-exported from server.ts for ergonomic imports. */
export const circuitBreaker = { execute, getState, resetForTesting };
