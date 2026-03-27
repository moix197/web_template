// ============================================================================
// Worker Registry
// ============================================================================

/**
 * Initialize all workers
 *
 * This is a placeholder — consumer packages register their own workers
 * via QueueManager.registerWorker() during app startup.
 */
export const initializeWorkers = async (): Promise<void> => {
    console.log("[Queue] Worker initialization — consumer packages register workers individually");
};
