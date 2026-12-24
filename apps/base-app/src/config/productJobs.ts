/**
 * The product's recurring jobs (`packages/product/server.ts`), on a queue of
 * their own: core's jobs and queues do not change. Works with both queue drivers.
 */
import { isValidCronPattern, PRODUCT_QUEUE, QueueManager } from "@moix197/queue/server";
import type { QueueJob } from "@moix197/queue";
import type { ProductJob } from "@moix197/helpers";
import { serverSettings } from "@moix197/product/server";
import { productTaskContext } from "@/lib/productTasks";

const JOB_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function jobProblem(job: ProductJob, names: readonly string[]): string | null {
    if (!JOB_NAME_PATTERN.test(job.name)) return "the name must be lowercase words joined by -";
    if (names.indexOf(job.name) !== names.lastIndexOf(job.name)) return "the name is used twice";
    if (!isValidCronPattern(job.schedule)) return `"${job.schedule}" is not a cron schedule`;
    return null;
}

/** The jobs as given; throws, stopping startup, on one that could never run. */
export function checkProductJobs(jobs: readonly ProductJob[] = []): readonly ProductJob[] {
    const names = jobs.map((job) => job.name);
    for (const job of jobs) {
        const problem = jobProblem(job, names);
        if (problem) throw new Error(`packages/product/server.ts, job "${job.name}": ${problem}`);
    }
    return jobs;
}

const productJobs = checkProductJobs(serverSettings.jobs);

/** For the queue dashboard: listed only when the product has jobs. */
export function productQueueNames(): readonly string[] {
    return productJobs.length > 0 ? [PRODUCT_QUEUE] : [];
}

async function runProductJob({ name }: QueueJob): Promise<void> {
    const job = productJobs.find((candidate) => candidate.name === name);
    // Queued by another release that still had it
    if (!job) return console.warn(`[ProductJobs] "${name}" is not a job of this release, skipped`);
    await job.run(productTaskContext());
}

/** Like core's jobs: one that cannot be registered is reported and the others go on. */
async function reportFailure(what: string, run: () => Promise<unknown>): Promise<void> {
    try {
        await run();
    } catch (error) {
        console.error(`[Setup] Product jobs: ${what} failed:`, error);
    }
}

/** Registers the worker and the schedules. Does nothing when the product has no jobs. */
export async function initializeProductJobs(systemTenantId: string): Promise<void> {
    if (productJobs.length === 0) return;
    QueueManager.registerWorker(PRODUCT_QUEUE, runProductJob);
    await reportFailure("removing the old schedules", () => QueueManager.removeAllRepeatingJobs(PRODUCT_QUEUE));
    for (const { name, schedule } of productJobs) {
        const data = { jobType: name, jobName: name, tenantId: systemTenantId, data: {} };
        await reportFailure(`registering "${name}"`, () => QueueManager.addRecurringJob(PRODUCT_QUEUE, name, data, schedule));
    }
    console.log(`[Setup] ${productJobs.length} product job(s) set up`);
}
