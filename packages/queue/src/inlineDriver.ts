import { CronExpressionParser } from "cron-parser";
import type { AddJobOptions, JobProcessor, QueueJob } from "./types";

// ============================================================================
// Inline Queue Driver (QUEUE_DRIVER=inline)
// ============================================================================
//
// Serverless replacement for BullMQ: no Redis, no persistent workers.
// - addJob() runs the registered processor in-process (optionally deferred
//   via an injected hook such as next/server `after()`).
// - Recurring jobs are only stored; runDueRecurringJobs() executes the ones
//   whose cron schedule fired inside a time window (called by a cron route).
// Trade-offs: no retries, no delays, no cross-instance dedupe.

/**
 * Schedules a task to run later (e.g. after the HTTP response is sent).
 * Return false when the task can't be deferred (e.g. no request scope);
 * the driver then runs it awaited.
 */
export type InlineDeferFn = (task: () => Promise<void>) => boolean;

/**
 * Atomically claims one occurrence of a recurring job across instances.
 * Resolves true only if no run at or after `occurrence` was recorded for
 * `key` (`${queueName}:${jobName}`); the caller then runs the job.
 */
export type RecurringRunClaimFn = (key: string, occurrence: Date) => Promise<boolean>;

export interface RecurringJobDefinition {
    queueName: string;
    jobName: string;
    data: object;
    cronPattern: string;
}

export interface RecurringJobRunResult {
    queueName: string;
    jobName: string;
    status: "completed" | "failed" | "skipped";
    occurrence?: string;
    error?: string;
}

export interface InlineJob extends QueueJob {
    id: string;
    name: string;
    data: unknown;
    queueName: string;
    opts: AddJobOptions;
    attemptsMade: number;
    timestamp: number;
    updateProgress: (progress: unknown) => Promise<void>;
    log: (row: string) => Promise<number>;
}

const LARGE_DELAY_WARN_MS = 60_000;
const MINUTE_MS = 60_000;
// Ticks arrive with jitter: look slightly ahead so a tick at 12:04:59 still
// picks up the 12:05 occurrence. Overlap is safe because each occurrence is
// claimed at most once (RecurringRunClaimFn).
const WINDOW_LOOKAHEAD_MS = 30_000;
const WINDOW_LOOKBACK_SLACK_MS = 60_000;

/**
 * BullMQ stores job data in Redis as JSON, so its processors receive plain JSON:
 * ObjectIds and Dates become strings, undefined is dropped, and nothing is shared
 * with the caller. Round-trip inline payloads the same way so processors behave
 * identically under both drivers.
 */
export function toSerializedJobData(data: unknown): unknown {
    return JSON.parse(JSON.stringify(data ?? {}));
}

function createInlineJob(
    queueName: string,
    name: string,
    data: unknown,
    opts: AddJobOptions,
    id: string
): InlineJob {
    return {
        id,
        name,
        data,
        queueName,
        opts,
        attemptsMade: 0,
        timestamp: Date.now(),
        updateProgress: async () => {},
        log: async () => 0,
        moveToDelayed: async () => {
            console.warn(
                `[Queue:inline] moveToDelayed is not supported; job ${id} in ${queueName} will not be retried`
            );
        },
    };
}

/**
 * Latest occurrence of the cron pattern in (windowStart, windowEnd], or null.
 * Patterns are evaluated in UTC, the same as the BullMQ job schedulers.
 */
export function getLatestOccurrenceInWindow(
    cronPattern: string,
    windowStart: Date,
    windowEnd: Date
): Date | null {
    const interval = CronExpressionParser.parse(cronPattern, {
        currentDate: new Date(windowEnd.getTime() + 1),
        tz: "UTC",
    });
    const latest = interval.prev().toDate();
    return latest.getTime() > windowStart.getTime() ? latest : null;
}

/** Minute, hour, day, month, weekday. The parser guesses a missing one, so `0 6 * *` would run at another time than meant. */
const CRON_FIELDS = 5;

/** Whether both queue drivers can run it: bullmq brings an older parser, which refuses `W` (nearest weekday) as a day. */
export function isValidCronPattern(cronPattern: string): boolean {
    const fields = cronPattern.trim().split(/\s+/);
    if (fields.length !== CRON_FIELDS || /w/i.test(fields[2] ?? "")) return false;
    try {
        CronExpressionParser.parse(cronPattern, { tz: "UTC" });
        return true;
    } catch {
        return false;
    }
}

export class InlineQueueDriver {
    private processors = new Map<string, JobProcessor>();
    private recurringJobs = new Map<string, RecurringJobDefinition>();
    private inFlightJobIds = new Set<string>();
    private deferFn: InlineDeferFn | null = null;
    private claimFn: RecurringRunClaimFn | null = null;
    private jobCounter = 0;

    registerProcessor(queueName: string, processor: JobProcessor): void {
        this.processors.set(queueName, processor);
        console.log(`[Queue:inline] Registered processor for: ${queueName}`);
    }

    getProcessorNames(): string[] {
        return [...this.processors.keys()];
    }

    setDefer(deferFn: InlineDeferFn | null): void {
        this.deferFn = deferFn;
    }

    /** Without a claim fn every due occurrence runs (single-instance only). */
    setRecurringRunClaim(claimFn: RecurringRunClaimFn | null): void {
        this.claimFn = claimFn;
    }

    async addJob(
        queueName: string,
        jobName: string,
        data: object,
        options: AddJobOptions = {}
    ): Promise<void> {
        const processor = this.processors.get(queueName);
        if (!processor) {
            throw new Error(
                `[Queue:inline] No processor registered for queue "${queueName}"`
            );
        }

        const jobId = options.jobId ?? `inline-${++this.jobCounter}`;
        const dedupeKey = `${queueName}:${jobId}`;
        if (this.inFlightJobIds.has(dedupeKey)) {
            console.log(`[Queue:inline] Job ${jobId} already running in ${queueName}, skipping duplicate`);
            return;
        }

        if ((options.delay ?? 0) > LARGE_DELAY_WARN_MS) {
            console.warn(
                `[Queue:inline] Ignoring delay of ${options.delay}ms for ${jobName} in ${queueName}; running now`
            );
        }

        const job = createInlineJob(queueName, jobName, toSerializedJobData(data), options, jobId);
        this.inFlightJobIds.add(dedupeKey);
        const task = async () => {
            try {
                await this.runJob(processor, job);
            } finally {
                this.inFlightJobIds.delete(dedupeKey);
            }
        };

        if (this.deferFn?.(task)) return;
        await task();
    }

    addRecurringJob(definition: RecurringJobDefinition): void {
        const key = `${definition.queueName}:${definition.jobName}`;
        this.recurringJobs.set(key, definition);
    }

    removeRecurringJobs(queueName: string): number {
        let removed = 0;
        for (const [key, definition] of this.recurringJobs) {
            if (definition.queueName === queueName) {
                this.recurringJobs.delete(key);
                removed++;
            }
        }
        return removed;
    }

    getRecurringJobs(): RecurringJobDefinition[] {
        return [...this.recurringJobs.values()];
    }

    /**
     * Run the latest occurrence of every recurring job whose cron fired in
     * (now - windowMinutes - 60s, now + 30s]. With a claim fn each occurrence
     * runs at most once across overlapping ticks and instances.
     */
    async runDueRecurringJobs(
        now: Date = new Date(),
        windowMinutes: number = 5
    ): Promise<RecurringJobRunResult[]> {
        const windowEnd = new Date(now.getTime() + WINDOW_LOOKAHEAD_MS);
        const windowStart = new Date(
            now.getTime() - windowMinutes * MINUTE_MS - WINDOW_LOOKBACK_SLACK_MS
        );

        const runs = this.getRecurringJobs().map((definition) =>
            this.runRecurringJobIfDue(definition, windowStart, windowEnd)
        );
        const settled = await Promise.allSettled(runs);

        return settled
            .map((outcome) => (outcome.status === "fulfilled" ? outcome.value : null))
            .filter((result): result is RecurringJobRunResult => result !== null);
    }

    reset(): void {
        this.processors.clear();
        this.recurringJobs.clear();
        this.inFlightJobIds.clear();
        this.deferFn = null;
        this.claimFn = null;
    }

    private async runRecurringJobIfDue(
        definition: RecurringJobDefinition,
        windowStart: Date,
        windowEnd: Date
    ): Promise<RecurringJobRunResult | null> {
        const { queueName, jobName, data, cronPattern } = definition;

        let occurrence: Date | null;
        try {
            occurrence = getLatestOccurrenceInWindow(cronPattern, windowStart, windowEnd);
        } catch {
            return { queueName, jobName, status: "failed", error: `Invalid cron pattern "${cronPattern}"` };
        }
        if (!occurrence) return null;
        const base = { queueName, jobName, occurrence: occurrence.toISOString() };

        const processor = this.processors.get(queueName);
        if (!processor) {
            console.warn(`[Queue:inline] No processor for recurring job ${jobName} in ${queueName}, skipping`);
            return { ...base, status: "skipped", error: "No processor registered" };
        }

        const claimError = await this.claimOccurrence(`${queueName}:${jobName}`, occurrence);
        if (claimError === "already-run") return null;
        if (claimError) return { ...base, status: "failed", error: claimError };

        const job = createInlineJob(
            queueName,
            jobName,
            toSerializedJobData(data),
            {},
            `recurring-${jobName}-${occurrence.getTime()}`
        );
        const error = await this.runJob(processor, job);
        return error ? { ...base, status: "failed", error } : { ...base, status: "completed" };
    }

    /** undefined = claimed (run it), "already-run" = another tick owns it, else an error message. */
    private async claimOccurrence(key: string, occurrence: Date): Promise<string | undefined> {
        if (!this.claimFn) return undefined;
        try {
            return (await this.claimFn(key, occurrence)) ? undefined : "already-run";
        } catch (error) {
            console.error(`[Queue:inline] Failed to claim recurring job ${key}:`, error);
            return `Claim failed: ${(error as Error)?.message ?? String(error)}`;
        }
    }

    /** Runs a processor, logging failures like a BullMQ worker would. Returns the error message on failure. */
    private async runJob(processor: JobProcessor, job: InlineJob): Promise<string | undefined> {
        try {
            await processor(job);
            console.log(`[Queue:inline] Job ${job.id} in ${job.queueName} completed`);
            return undefined;
        } catch (error) {
            const err = error as Error;
            // Never log job.data: it carries magic-link tokens, invite URLs and emails.
            console.error(
                `[Queue:inline] Job ${job.id} (${job.name}) in ${job.queueName} failed on attempt ${job.attemptsMade + 1}:`,
                err?.message,
                `\n  Stack: ${err?.stack ?? "no stack"}`
            );
            return err?.message ?? String(error);
        }
    }
}
