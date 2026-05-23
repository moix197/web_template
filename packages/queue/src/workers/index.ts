// ============================================================================
// Worker Registry
// ============================================================================

import { logger } from "@moix197/observability/server";

/**
 * Initialize all workers
 *
 * This is a placeholder — consumer packages register their own workers
 * via QueueManager.registerWorker() during app startup.
 */
export const initializeWorkers = async (): Promise<void> => {
    logger.info("[Queue] Worker initialization — consumer packages register workers individually");
};
