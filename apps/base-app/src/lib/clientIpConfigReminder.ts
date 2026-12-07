import { describeClientIpConfigProblem } from "@moix197/rate-limit/server";

const ONE_HOUR_MS = 60 * 60 * 1000;

let reminder: ReturnType<typeof setInterval> | null = null;

interface ClientIpConfigReminderOptions {
    intervalMs?: number;
    describeProblem?: () => string | null;
    logError?: (message: string) => void;
}

/**
 * Repeats the boot-time client-IP configuration error (at most once per
 * `intervalMs`, default 1 h) for as long as the misconfiguration holds, so it
 * is not lost after the first log lines of a long-running process. One timer
 * per process, `unref`'d (never keeps the process alive); it stops itself
 * once the problem is gone. Call only on the Node.js runtime (instrumentation).
 */
export function startClientIpConfigReminder({
    intervalMs = ONE_HOUR_MS,
    describeProblem = () => describeClientIpConfigProblem(),
    logError = console.error,
}: ClientIpConfigReminderOptions = {}): void {
    if (reminder || !describeProblem()) return;
    reminder = setInterval(() => {
        const problem = describeProblem();
        if (problem) logError(problem);
        else stopClientIpConfigReminder();
    }, intervalMs);
    reminder.unref?.();
}

export function stopClientIpConfigReminder(): void {
    if (reminder) clearInterval(reminder);
    reminder = null;
}
