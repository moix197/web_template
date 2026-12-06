// Queue adapter for email ingest jobs
// Mirrors the pattern in packages/mailer/src/queueAdapter.ts

import { EMAIL_INGEST_QUEUE } from "./constants";

let QueueManagerInstance: any = null;

function initializeQueueImports(): boolean {
    if (QueueManagerInstance) return true;
    try {
        const queueModule = require("@moix197/queue/server");
        QueueManagerInstance = queueModule.QueueManager;
        return true;
    } catch {
        return false;
    }
}

function isQueueAvailable(): boolean {
    if (!initializeQueueImports()) return false;
    try {
        return QueueManagerInstance?.isInitialized?.() || false;
    } catch {
        return false;
    }
}

export async function enqueueEmailIngest(
    integrationId: string,
    historyId: string
): Promise<void> {
    if (!isQueueAvailable()) {
        console.error(
            `[EmailQueueAdapter] Queue not initialized, ingest job dropped (integration ${integrationId}, historyId ${historyId}). ` +
                "Enable ENABLE_QUEUE_WORKERS or set QUEUE_DRIVER=inline."
        );
        return;
    }

    await QueueManagerInstance.addJob(
        EMAIL_INGEST_QUEUE,
        "email-ingest",
        { type: "EMAIL_INGEST", integrationId, historyId },
        { jobId: `email_ingest_${integrationId}`, delay: 2000, removeOnComplete: true, removeOnFail: true }
    );
}
