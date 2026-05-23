/**
 * trackDuration — server-only utility.
 *
 * Wraps an async function, measures wall-clock duration via performance.now(),
 * and logs the result via the structured logger.
 *
 * On success: logger.info(label, { durationMs, ...meta })
 * On error:   logger.warn(label + " failed", { durationMs, error: err.message, ...meta })
 *             then re-throws the original error.
 *
 * Never uses console.*.
 */

import { logger } from "./logger";

export interface TrackDurationOpts {
    /** Maximum ms to wait for fn() before rejecting with a timeout error. */
    timeoutMs?: number;
    /** Additional fields merged into the log entry. */
    meta?: Record<string, unknown>;
}

/**
 * Execute `fn`, measure its duration, and log the result.
 *
 * @param label   Log message prefix (success: `label`; failure: `label + " failed"`)
 * @param fn      Async function to measure
 * @param opts    Optional timeout and extra log metadata
 * @returns       Resolves with the return value of `fn`
 */
export async function trackDuration<T>(
    label: string,
    fn: () => Promise<T>,
    opts?: TrackDurationOpts,
): Promise<T> {
    const start = performance.now();

    let fnPromise: Promise<T> = fn();

    if (opts?.timeoutMs !== undefined) {
        const timeoutMs = opts.timeoutMs;
        const timeoutPromise = new Promise<T>((_resolve, reject) => {
            setTimeout(() => {
                reject(new Error(`trackDuration: "${label}" timed out after ${timeoutMs}ms`));
            }, timeoutMs);
        });
        fnPromise = Promise.race([fnPromise, timeoutPromise]);
    }

    try {
        const result = await fnPromise;
        const durationMs = Math.round((performance.now() - start) * 100) / 100;
        logger.info(label, { durationMs, ...opts?.meta });
        return result;
    } catch (err) {
        const durationMs = Math.round((performance.now() - start) * 100) / 100;
        const message = err instanceof Error ? err.message : String(err);
        logger.warn(label + " failed", { durationMs, error: message, ...opts?.meta });
        throw err;
    }
}
