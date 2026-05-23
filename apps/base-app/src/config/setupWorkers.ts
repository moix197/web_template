import {
    initializeQueues,
    QueueManager,
} from "@moix197/queue/server";
import { initializeSubscriptionWorkers } from "@moix197/payments/server";
import { initializeEmailIngestWorker } from "@moix197/email-integrations/server";
import { initializeAiPipelineWorker } from "@moix197/ai-email/server";
import { initializeNotificationWorker } from "@moix197/server-helpers/src/workers/notificationWorker";
import { basicModels } from "@/data/models/models";
import { basicConfigs } from "@/data/config/configs";
import { getDataFromDb, addItemToDb, updateItemFromDb, findOneAndUpdateInDb, deleteItemFromDb, checkIfItemExistsOnDb } from "@moix197/db/server";
import { circuitBreaker } from "@moix197/observability/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { sendEmails } from "@moix197/mailer/server";
import { scheduledJobs, getJobSchedule, isJobEnabled } from "./scheduledJobs";
import incomingEmailsConfig from "@/data/config/incomingEmails";
import aiEmailConfig from "@/data/config/aiEmailConfig";
import { getEmailIntegrationsConfig } from "@moix197/email-integrations/config";
import {
    initializeEmailWorkers,
    initializeScheduledJobWorkers,
    SCHEDULED_QUEUE,
} from "@moix197/mailer/server";

// Singleton flag to ensure workers only initialize once
let workersInitialized = false;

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
 * - SYSTEM_TENANT_ID - Required for worker initialization
 */
function setupWorkers() {
    // Skip if already initialized (singleton pattern)
    if (workersInitialized) {
        console.log("[Setup] Workers already initialized, skipping...");
        return;
    }

    // Check if workers should be enabled (default: false for local dev)
    const enableWorkers = process.env.ENABLE_QUEUE_WORKERS === "true";

    if (!enableWorkers) {
        console.log(
            "[Setup] Queue workers disabled (set ENABLE_QUEUE_WORKERS=true to enable)"
        );
        workersInitialized = true; // Mark as "handled" so we don't spam logs
        return;
    }

    console.log("[Setup] Initializing BullMQ workers...");

    try {
        const systemTenantId = process.env.SYSTEM_TENANT_ID;

        if (!systemTenantId) {
            console.warn(
                "[Setup] SYSTEM_TENANT_ID not set, skipping worker initialization"
            );
            return;
        }

        // Initialize queue system (async but don't await to avoid blocking app startup)
        initializeQueues({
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

                // Initialize subscription workers
                await initializeSubscriptionWorkers({
                    models: basicModels,
                    systemTenantId,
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
                    afterNewHooks: incomingEmailsConfig.afterNew,
                    ingestionFilters: emailIntegrationsConfig.ingestionFilters,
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
                /*await initializeScheduledJobWorkers({
                    models: basicModels,
                    systemTenantId,
                    getDataFromDb,
                });*/

                console.log("[Setup] Scheduled job workers initialized");

                // Register global scheduled jobs from config
                await registerScheduledJobs(systemTenantId);

                console.log("[Setup] Scheduled jobs registered");

                workersInitialized = true;
                console.log("[Setup] All workers initialized successfully");
            })
            .catch((error) => {
                console.error("[Setup] Failed to initialize workers:", error);
                // Don't throw - allow app to continue running
                // Workers can be initialized manually later if needed
            });
    } catch (error) {
        console.error("[Setup] Error during worker setup:", error);
        // Don't throw - allow app to continue running
    }
}

export { setupWorkers };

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
