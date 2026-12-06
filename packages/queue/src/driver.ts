// ============================================================================
// Queue Driver Selection
// ============================================================================
//
// bullmq (default): Redis-backed queues with persistent workers (Docker).
// inline: no Redis; jobs run in-process when added and recurring jobs run
//         when an external scheduler calls runDueRecurringJobs() (serverless).

export type QueueDriver = "bullmq" | "inline";

export function getQueueDriver(): QueueDriver {
    return process.env.QUEUE_DRIVER?.trim().toLowerCase() === "inline"
        ? "inline"
        : "bullmq";
}

export function isInlineQueueDriver(): boolean {
    return getQueueDriver() === "inline";
}
