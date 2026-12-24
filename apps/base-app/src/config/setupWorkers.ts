import { after } from "next/server";
import {
    initializeQueues,
    isInlineQueueDriver,
    QueueManager,
} from "@moix197/queue/server";
import { initializeSubscriptionWorkers } from "@moix197/payments/server";
import { initializeEmailIngestWorker } from "@moix197/email-integrations/server";
import { initializeAiPipelineWorker } from "@moix197/ai-email/server";
import { initializeNotificationWorker } from "@moix197/server-helpers/src/workers/notificationWorker";
import { isHookActionEntry } from "@moix197/server-helpers";
import type { HookAction } from "@moix197/helpers";
import { basicModels } from "@/data/models/models";
import { basicConfigs } from "@/data/config/configs";
import { getDataFromDb, addItemToDb, updateItemFromDb, findOneAndUpdateInDb, deleteItemFromDb, checkIfItemExistsOnDb, claimRecurringJobRun } from "@moix197/db/server";
import { getSystemTenantId } from "@moix197/db/utils/systemIds";
import { circuitBreaker } from "@moix197/observability/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import RecurringJobRun from "@/data/models/RecurringJobRun.model";
import { sendEmails } from "@moix197/mailer/server";
import {
    scheduledJobs,
    getJobSchedule,
    isJobEnabled,
    isNotificationDigestEnabled,
    isUnfinishedPaymentsCheckEnabled,
} from "./scheduledJobs";
import { initializeProductJobs } from "./productJobs";
import incomingEmailsConfig from "@/data/config/incomingEmails";
import aiEmailConfig from "@/data/config/aiEmailConfig";
import { getEmailIntegrationsConfig } from "@moix197/email-integrations/config";
import { createNotificationDigestDeps } from "@/lib/notificationDigest";
import { createTenantFeatureCheck, isBillingEnabledForIndustry } from "@/lib/tenantFeatureCheck";
import {
    initializeEmailWorkers,
    initializeScheduledJobWorkers,
    SCHEDULED_QUEUE,
} from "@moix197/mailer/server";

// Setup promise on globalThis: instrumentation and route bundles are separate
// module instances, so a module-level flag would not be shared between them.
const globalForWorkers = globalThis as typeof globalThis & {
    __workersSetupPromise?: Promise<void>;
};

/**
 * Inline driver defer hook: run jobs after the HTTP response is sent so
 * webhooks return fast. Outside a request scope after() throws; returning
 * false makes the driver run the job awaited instead.
 */
function deferUntilAfterResponse(task: () => Promise<void>): boolean {
    try {
        after(task);
        return true;
    } catch {
        return false;
    }
}

/**
 * Register global scheduled jobs from config
 *
 * Loops through scheduledJobs config and registers each enabled job
 * with BullMQ as a recurring job
 *
 * @param systemTenantId - System tenant ID for job data
 */
async function registerScheduledJobs(systemTenantId: string): Promise<void> {
    // Clean slate: Remove old repeating jobs before registering new ones
    // This ensures schedule updates take effect immediately and prevents duplicates
    console.log("[Setup] Cleaning old scheduled jobs before re-registering...");

    try {
        await QueueManager.removeAllRepeatingJobs(SCHEDULED_QUEUE);
    } catch (error) {
        console.error("[Setup] Failed to clean old jobs:", error);
        // Continue anyway - first startup won't have old jobs to remove
    }

    // Register current jobs from config
    console.log(
        `[Setup] Registering ${scheduledJobs.length} scheduled jobs from config...`
    );

    for (const job of scheduledJobs) {
        // Check if job is enabled (respects environment variable)
        if (!isJobEnabled(job)) {
            console.log(
                `[Setup] Skipping disabled job: ${job.name} (${job.description})`
            );
            continue;
        }

        try {
            // Get effective schedule (respects environment variable override)
            const schedule = getJobSchedule(job);

            // Register recurring job with BullMQ
            await QueueManager.addRecurringJob(
                job.queueName || SCHEDULED_QUEUE,
                job.name,
                {
                    jobType: job.jobType,
                    jobName: job.name,
                    tenantId: systemTenantId,
                    data: job.data || {},
                },
                schedule
            );

            console.log(
                `[Setup] Registered scheduled job: ${job.name} (${schedule})`
            );
        } catch (error) {
            console.error(
                `[Setup] Failed to register scheduled job ${job.name}:`,
                error
            );
            // Continue with other jobs even if one fails
        }
    }

    console.log("[Setup] Finished registering scheduled jobs");
}

/**
 * incomingEmails `afterNew` as hook actions: the entries the engine would run
 * anyway (it skips non-actions), narrowed because the config literal is untyped.
 */
function incomingEmailAfterNewHooks(): HookAction[] {
    const hooks: readonly unknown[] = incomingEmailsConfig.afterNew;
    return hooks.filter(isHookActionEntry);
}

/**
 * Register every worker/processor and the global scheduled jobs.
 * Shared by the BullMQ and inline drivers.
 */
async function initializeAllWorkers(systemTenantId: string): Promise<void> {
    // Initialize subscription workers
    await initializeSubscriptionWorkers({
        models: basicModels,
        systemTenantId,
        isBillingEnabledForIndustry,
        isUnfinishedPaymentsCheckEnabled,
    });

    console.log("[Setup] Subscription workers initialized");

    // Initialize email workers
    await initializeEmailWorkers();

    console.log("[Setup] Email workers initialized");

    // Initialize email ingest worker (Gmail)
    const emailIntegrationsConfig = getEmailIntegrationsConfig();
    initializeEmailIngestWorker({
        getDataFromDb,
        updateItemFromDb,
        addItemToDb,
        sendEmails,
        models: basicModels,
        afterNewHooks: incomingEmailAfterNewHooks(),
        ingestionFilters: emailIntegrationsConfig.ingestionFilters,
        isTenantFeatureEnabled: createTenantFeatureCheck("gmail", { getDataFromDb, models: basicModels }),
    });

    console.log("[Setup] Email ingest worker initialized");

    // Initialize AI pipeline worker
    initializeAiPipelineWorker({
        getDataFromDb,
        updateItemFromDb,
        addItemToDb,
        findOneAndUpdateInDb,
        deleteItemFromDb,
        models: basicModels,
        pipelineConfig: aiEmailConfig,
        isTenantFeatureEnabled: createTenantFeatureCheck("aiEmail", { getDataFromDb, models: basicModels }),
    });

    console.log("[Setup] AI pipeline worker initialized");

    // Initialize notification worker
    initializeNotificationWorker({
        models: basicModels,
        addItemToDb,
        checkIfItemExistsOnDb,
    });

    console.log("[Setup] Notification worker initialized");

    // Initialize scheduled job workers
    await initializeScheduledJobWorkers({
        models: basicModels,
        systemTenantId,
        getDataFromDb,
        notificationDigest: createNotificationDigestDeps({ systemTenantId, isEnabled: isNotificationDigestEnabled }),
    });

    console.log("[Setup] Scheduled job workers initialized");

    // Register global scheduled jobs from config
    await registerScheduledJobs(systemTenantId);

    console.log("[Setup] Scheduled jobs registered");

    // Last, and its failure stays its own: core's jobs keep running
    await initializeProductJobs(systemTenantId).catch((error: unknown) =>
        console.error("[Setup] Failed to register the product's jobs:", error),
    );
}

/**
 * Setup BullMQ workers
 *
 * Initializes:
 * - Queue system (Redis connection, queues)
 * - Subscription lifecycle workers (cancel expired, activate scheduled, cancel PayPal)
 * - Email workers (async email sending with retries)
 *
 * Runs automatically on app startup via setupAllModules()
 * Uses singleton pattern to prevent multiple initializations
 *
 * Environment variables:
 * - ENABLE_QUEUE_WORKERS=true - Enable workers (typically staging/production only)
 * - QUEUE_DRIVER=inline - Serverless mode: processors are always registered
 *   (no Redis, ENABLE_QUEUE_WORKERS ignored); jobs run in-process
 * - SYSTEM_TENANT_ID - Optional: when unset, the system tenant id resolved by
 *   the system bootstrap is used; workers are skipped until one of them exists
 */
function setupWorkers() {
    // Skip if already initialized (singleton pattern)
    if (globalForWorkers.__workersSetupPromise) {
        console.log("[Setup] Workers already initialized, skipping...");
        return;
    }

    // Check if workers should be enabled (default: false for local dev)
    const enableWorkers =
        isInlineQueueDriver() || process.env.ENABLE_QUEUE_WORKERS === "true";

    if (!enableWorkers) {
        console.log(
            "[Setup] Queue workers disabled (set ENABLE_QUEUE_WORKERS=true to enable)"
        );
        // Mark as "handled" so we don't spam logs
        globalForWorkers.__workersSetupPromise = Promise.resolve();
        return;
    }

    console.log(
        `[Setup] Initializing queue workers (driver: ${QueueManager.getDriver()})...`
    );

    try {
        const systemTenantId = getSystemTenantId();

        if (!systemTenantId) {
            console.warn(
                "[Setup] System tenant id unresolved (SYSTEM_TENANT_ID unset and bootstrap has not completed), skipping worker initialization"
            );
            return;
        }

        if (isInlineQueueDriver()) {
            QueueManager.setInlineDefer(deferUntilAfterResponse);
            // Each recurring occurrence runs once across ticks and instances
            QueueManager.setRecurringRunClaim((key, occurrence) =>
                claimRecurringJobRun({
                    tenantId: systemTenantId,
                    key,
                    occurrence,
                    runModel: RecurringJobRun,
                })
            );
        }

        // Initialize queue system (async but don't await to avoid blocking app startup)
        const setupPromise: Promise<void> = initializeQueues({
            models: basicModels,
            configs: basicConfigs,
            jobHistoryDeps: {
                getDataFromDb,
                addItemToDb,
                circuitBreaker,
                validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
            },
        })
            .then(async () => {
                console.log("[Setup] Queue system initialized");
                await initializeAllWorkers(systemTenantId);
                console.log("[Setup] All workers initialized successfully");
            })
            .catch((error: unknown) => {
                console.error("[Setup] Failed to initialize workers:", error);
                // Forget the failed attempt so ensureWorkersReady() retries,
                // and surface the error to anyone awaiting it
                if (globalForWorkers.__workersSetupPromise === setupPromise) {
                    globalForWorkers.__workersSetupPromise = undefined;
                }
                throw error;
            });
        // Fire-and-forget callers (instrumentation) must not crash the app
        setupPromise.catch(() => {});
        globalForWorkers.__workersSetupPromise = setupPromise;
    } catch (error) {
        console.error("[Setup] Error during worker setup:", error);
        // Don't throw - allow app to continue running
    }
}

/**
 * Run setupWorkers() if it hasn't run (or failed) in this process and wait
 * until every processor and scheduled job is registered. Rejects when setup
 * failed or could not start (e.g. system tenant id unresolved). Used by
 * /api/cron/tick, which can be the first request a fresh instance receives.
 */
function ensureWorkersReady(): Promise<void> {
    if (!globalForWorkers.__workersSetupPromise) setupWorkers();
    return (
        globalForWorkers.__workersSetupPromise ??
        Promise.reject(
            new Error(
                "Queue workers not initialized (system tenant id unresolved: set SYSTEM_TENANT_ID or let bootstrap complete)"
            )
        )
    );
}

export { setupWorkers, ensureWorkersReady };

/**
 * Setup graceful shutdown handlers
 *
 * Listens for SIGTERM and SIGINT signals (from Ctrl+C, Docker stop, etc.)
 * and gracefully shuts down workers before process termination.
 *
 * This prevents job loss by:
 * 1. Stopping new job acceptance
 * 2. Waiting for active jobs to complete
 * 3. Closing Redis connections
 * 4. Exiting cleanly
 *
 * Call this once during app initialization
 */
export function setupGracefulShutdown(): void {
    // Inline driver: no workers or Redis to drain, and serverless platforms
    // manage process lifecycle themselves (process.exit would be harmful)
    if (isInlineQueueDriver()) {
        console.log("[Setup] Inline queue driver, skipping graceful shutdown handlers");
        return;
    }

    // Track if shutdown already initiated
    let shuttingDown = false;

    const handleShutdown = async (signal: string) => {
        if (shuttingDown) {
            console.log(
                `[Shutdown] ${signal} received, but shutdown already in progress`
            );
            return;
        }

        shuttingDown = true;
        console.log(
            `[Shutdown] ${signal} received, initiating graceful shutdown...`
        );

        try {
            // Give workers time to finish active jobs (max 30 seconds)
            const shutdownTimeout = setTimeout(() => {
                console.error("[Shutdown] Timeout reached, forcing shutdown");
                process.exit(1);
            }, 30000);

            // Shutdown queue system (closes workers and Redis)
            if (QueueManager.isInitialized()) {
                console.log("[Shutdown] Shutting down queue system...");
                await QueueManager.shutdown();
                console.log("[Shutdown] Queue system shut down successfully");
            }

            clearTimeout(shutdownTimeout);

            console.log("[Shutdown] Graceful shutdown completed");
            process.exit(0);
        } catch (error) {
            console.error("[Shutdown] Error during shutdown:", error);
            process.exit(1);
        }
    };

    // Listen for termination signals
    process.on("SIGTERM", () => handleShutdown("SIGTERM"));
    process.on("SIGINT", () => handleShutdown("SIGINT"));

    console.log("[Setup] Graceful shutdown handlers registered");
}
