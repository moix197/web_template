// Subscription Workers Initialization
// Registers subscription lifecycle workers with BullMQ

import { QueueManager, CRON_PATTERNS } from "@moix197/queue/server";
import type { QueueJob } from "@moix197/queue";
import type { SubscriptionJobData } from "../types";
import type { ModelRegistry } from "../documents";
import type { UpdateTenantStatusDeps } from "../helpers/tenantStatus";
import { SUBSCRIPTION_QUEUE } from "../constants";
import { addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { sendEmails } from "@moix197/mailer/server";
import { initializePaymentProvider } from "../helpers/provider";
import {
    cancelExpiredSubscriptions,
    activateScheduledSubscriptions,
    cancelPayPalSubscriptionsBeforeExpiry,
    expireTrials,
    activatePaidSubscriptions,
    cleanupDuplicateActiveSubscriptions,
} from "../helpers/subscriptionLifecycle";
import { cancelSupersededProviderSubscriptions } from "../helpers/supersededSubscriptions";
import { sweepUnpaidActiveSubscriptions } from "../helpers/unpaidActiveSweep";
import { checkUnfinishedPayments } from "../helpers/unfinishedPayments";

interface SubscriptionWorkerConfig {
    models: ModelRegistry;
    systemTenantId: string;
    /** Billing off for an industry: the lifecycle jobs never change its tenants (`UpdateTenantStatusDeps`). */
    isBillingEnabledForIndustry?: UpdateTenantStatusDeps["isBillingEnabledForIndustry"];
    /** Asked at every run: Redis keeps the schedule of a job switched off since. Absent = on. */
    isUnfinishedPaymentsCheckEnabled?: () => boolean;
}

/**
 * Subscription processor - handles all subscription lifecycle jobs
 *
 * Job Types:
 * - cancel-expired: Cancel subscriptions where cancelAt <= now()
 * - activate-scheduled: Activate subscriptions where scheduledActivationDate <= now()
 * - cancel-paypal: Cancel PayPal subscriptions 48hrs before expiry
 * - expire-trials: Expire trial subscriptions and send warning emails
 * - activate-paid: Activate pending_activation subscriptions with paid invoices (webhook fallback)
 * - cleanup-duplicate-active: End all but the newest active subscription per tenant
 * - cancel-superseded: Cancel (retrying) the provider subscription of superseded rows
 * - sweep-unpaid-active: Paid subscriptions active past their period without payment
 *   (SUBSCRIPTION_UNPAID_SWEEP=report logs only; enforce suspends + pauses the tenant)
 * - check-unfinished-payments: Ask the provider about captures and payments left without
 *   an end, over all tenants, and record the answer (scheduled by the app)
 */
async function subscriptionProcessor(
    job: QueueJob<SubscriptionJobData>,
    config: SubscriptionWorkerConfig
) {
    const { models, systemTenantId, isBillingEnabledForIndustry } = config;
    const { jobType } = job.data;
    console.log(
        `[SubscriptionWorker] Processing job: ${job.id}, type: ${jobType}`
    );

    // Prepare dependencies for lifecycle functions
    const deps = {
        getDataFromDb,
        updateItemFromDb,
        addItemToDb,
        initializePaymentProvider,
        secureBroadcast,
        sendEmails,
        models,
        systemTenantId,
        isBillingEnabledForIndustry,
    };

    try {
        let result: unknown;

        switch (jobType) {
            case "cancel-expired":
                result = await cancelExpiredSubscriptions(deps);
                break;

            case "activate-scheduled":
                result = await activateScheduledSubscriptions(deps);
                break;

            case "cancel-paypal":
                result = await cancelPayPalSubscriptionsBeforeExpiry(deps);
                break;

            case "expire-trials":
                result = await expireTrials(deps);
                break;

            case "activate-paid":
                result = await activatePaidSubscriptions(deps);
                break;

            case "cleanup-duplicate-active":
                result = await cleanupDuplicateActiveSubscriptions(deps);
                break;

            case "cancel-superseded":
                result = await cancelSupersededProviderSubscriptions(deps);
                break;

            case "sweep-unpaid-active":
                result = await sweepUnpaidActiveSubscriptions(deps);
                break;

            case "check-unfinished-payments":
                result = config.isUnfinishedPaymentsCheckEnabled?.() === false ? "switched off" : await checkUnfinishedPayments(deps);
                break;

            default:
                throw new Error(`Unknown job type: ${jobType}`);
        }

        console.log(`[SubscriptionWorker] Job ${job.id} completed:`, result);

        return result;
    } catch (error) {
        console.error(`[SubscriptionWorker] Job ${job.id} failed:`, error);
        throw error;
    }
}

/**
 * Initialize subscription workers
 *
 * Registers workers with BullMQ and schedules recurring jobs
 *
 * @param config - Worker configuration (models, systemTenantId)
 */
export async function initializeSubscriptionWorkers(
    config: SubscriptionWorkerConfig
): Promise<void> {
    const { models, systemTenantId } = config;

    console.log("[SubscriptionWorkers] Initializing subscription workers...");

    try {
        // Register subscription worker with BullMQ
        QueueManager.registerWorker(
            SUBSCRIPTION_QUEUE,
            (job: QueueJob<SubscriptionJobData>) => subscriptionProcessor(job, config),
            parseInt(process.env.QUEUE_CONCURRENCY_SUBSCRIPTION || "5")
        );

        console.log("[SubscriptionWorkers] Worker registered");

        // Schedule recurring jobs (every 15 minutes)
        const cronPattern =
            process.env.QUEUE_SUBSCRIPTION_CRON ||
            CRON_PATTERNS.EVERY_15_MINUTES;

        // Job 1: Cancel expired subscriptions
        await QueueManager.addRecurringJob(
            SUBSCRIPTION_QUEUE,
            "cancel-expired",
            {
                jobType: "cancel-expired",
                tenantId: systemTenantId,
            },
            cronPattern
        );

        console.log(
            `[SubscriptionWorkers] Scheduled cancel-expired job (${cronPattern})`
        );

        // Job 2: Activate scheduled subscriptions
        await QueueManager.addRecurringJob(
            SUBSCRIPTION_QUEUE,
            "activate-scheduled",
            {
                jobType: "activate-scheduled",
                tenantId: systemTenantId,
            },
            cronPattern
        );

        console.log(
            `[SubscriptionWorkers] Scheduled activate-scheduled job (${cronPattern})`
        );

        // Job 3: Cancel PayPal subscriptions before expiry
        await QueueManager.addRecurringJob(
            SUBSCRIPTION_QUEUE,
            "cancel-paypal",
            {
                jobType: "cancel-paypal",
                tenantId: systemTenantId,
            },
            cronPattern
        );

        console.log(
            `[SubscriptionWorkers] Scheduled cancel-paypal job (${cronPattern})`
        );

        // Job 4: Expire trial subscriptions
        await QueueManager.addRecurringJob(
            SUBSCRIPTION_QUEUE,
            "expire-trials",
            {
                jobType: "expire-trials",
                tenantId: systemTenantId,
            },
            cronPattern
        );

        console.log(
            `[SubscriptionWorkers] Scheduled expire-trials job (${cronPattern})`
        );

        // Job 5: Activate paid subscriptions (fallback for webhook failures)
        await QueueManager.addRecurringJob(
            SUBSCRIPTION_QUEUE,
            "activate-paid",
            {
                jobType: "activate-paid",
                tenantId: systemTenantId,
            },
            cronPattern
        );

        console.log(
            `[SubscriptionWorkers] Scheduled activate-paid job (${cronPattern})`
        );

        // Job 6: Cleanup duplicate active subscriptions
        await QueueManager.addRecurringJob(
            SUBSCRIPTION_QUEUE,
            "cleanup-duplicate-active",
            {
                jobType: "cleanup-duplicate-active",
                tenantId: systemTenantId,
            },
            cronPattern
        );

        console.log(
            `[SubscriptionWorkers] Scheduled cleanup-duplicate-active job (${cronPattern})`
        );

        // Jobs 7-8: provider cancellation of superseded subscriptions (retried
        // every run until confirmed) and the unpaid-active backstop sweep.
        for (const jobType of ["cancel-superseded", "sweep-unpaid-active"] as const) {
            await QueueManager.addRecurringJob(
                SUBSCRIPTION_QUEUE,
                jobType,
                { jobType, tenantId: systemTenantId },
                cronPattern
            );
            console.log(`[SubscriptionWorkers] Scheduled ${jobType} job (${cronPattern})`);
        }

        console.log(
            "[SubscriptionWorkers] All subscription workers initialized successfully"
        );
    } catch (error) {
        console.error(
            "[SubscriptionWorkers] Failed to initialize subscription workers:",
            error
        );
        throw error;
    }
}
