import cronParser from "cron-parser";
import type { AddJobOptions } from "./types";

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

export type JobProcessor = (job: any, token?: string) => Promise<any>;

/**
 * Schedules a task to run later (e.g. after the HTTP response is sent).
 * Return false when the task can't be deferred (e.g. no request scope);
 * the driver then runs it awaited.
 */
export type InlineDeferFn = (task: () => Promise<void>) => boolean;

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
    error?: string;
}

export interface InlineJob {
    id: string;
    name: string;
    data: any;
    queueName: string;
    opts: AddJobOptions;
    attemptsMade: number;
    timestamp: number;
    updateProgress: (progress: unknown) => Promise<void>;
    log: (row: string) => Promise<number>;
    moveToDelayed: (timestamp: number, token?: string) => Promise<void>;
}

const LARGE_DELAY_WARN_MS = 60_000;
const MINUTE_MS = 60_000;

function createInlineJob(
    queueName: string,
    name: string,
    data: any,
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

/** True if the cron pattern has an occurrence in (windowStart, windowEnd]. */
export function isCronDueInWindow(
    cronPattern: string,
    windowStart: Date,
    windowEnd: Date
): boolean {
    const interval = cronParser.parseExpression(cronPattern, {
        currentDate: windowStart,
    });
    return interval.next().toDate().getTime() <= windowEnd.getTime();
}

export class InlineQueueDriver {
    private processors = new Map<string, JobProcessor>();
    private recurringJobs = new Map<string, RecurringJobDefinition>();
    private inFlightJobIds = new Set<string>();
    private deferFn: InlineDeferFn | null = null;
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

        const job = createInlineJob(queueName, jobName, data, options, jobId);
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
     * Run every recurring job whose cron schedule fired in the window
     * (now - windowMinutes, now], with `now` floored to the minute so
     * scheduler jitter of a few seconds doesn't skip an occurrence.
     */
    async runDueRecurringJobs(
        now: Date = new Date(),
        windowMinutes: number = 5
    ): Promise<RecurringJobRunResult[]> {
        const windowEnd = new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS);
        const windowStart = new Date(windowEnd.getTime() - windowMinutes * MINUTE_MS);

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
    }

    private async runRecurringJobIfDue(
        definition: RecurringJobDefinition,
        windowStart: Date,
        windowEnd: Date
    ): Promise<RecurringJobRunResult | null> {
        const { queueName, jobName, data, cronPattern } = definition;

        let due: boolean;
        try {
            due = isCronDueInWindow(cronPattern, windowStart, windowEnd);
        } catch (error) {
            return { queueName, jobName, status: "failed", error: `Invalid cron pattern "${cronPattern}"` };
        }
        if (!due) return null;

        const processor = this.processors.get(queueName);
        if (!processor) {
            console.warn(`[Queue:inline] No processor for recurring job ${jobName} in ${queueName}, skipping`);
            return { queueName, jobName, status: "skipped", error: "No processor registered" };
        }

        const job = createInlineJob(
            queueName,
            jobName,
            data,
            {},
            `recurring-${jobName}-${windowEnd.getTime()}`
        );
        const error = await this.runJob(processor, job);
        return error
            ? { queueName, jobName, status: "failed", error }
            : { queueName, jobName, status: "completed" };
    }

    /** Runs a processor, logging failures like a BullMQ worker would. Returns the error message on failure. */
    private async runJob(processor: JobProcessor, job: InlineJob): Promise<string | undefined> {
        try {
            await processor(job);
            console.log(`[Queue:inline] Job ${job.id} in ${job.queueName} completed`);
            return undefined;
        } catch (error) {
            const err = error as Error;
            console.error(
                `[Queue:inline] Job ${job.id} in ${job.queueName} failed:`,
                err?.message,
                `\n  Job data: ${JSON.stringify(job.data ?? {})}\n  Stack: ${err?.stack ?? "no stack"}`
            );
            return err?.message ?? String(error);
        }
    }
}
