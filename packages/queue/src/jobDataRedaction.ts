import { sanitizeObject } from "@moix197/observability";

/**
 * Job-data fields that carry recipients, sign-in/invite secrets or message
 * bodies (email jobs: `to`, `magicLink`, `approveUrl`, `html`, ...), on top
 * of sanitizeObject's PII list. One list for every place job data leaves the
 * process: job history, the admin job listing and its history endpoint.
 */
export const JOB_SECRET_FIELDS: readonly string[] = ["to", "cc", "bcc", "magicLink", "approveUrl", "html"];

/** Job data / return value safe to persist or return to an admin UI. */
export function sanitizeJobData(value: unknown): unknown {
    return sanitizeObject(value, [...JOB_SECRET_FIELDS]);
}

/**
 * A stored queueJobHistory record as returned to admins: `jobData` and
 * `returnValue` re-redacted (records written before the secret list existed
 * may still hold them).
 */
export function redactJobHistoryRecord<T extends Record<string, unknown>>(record: T): T {
    return { ...record, jobData: sanitizeJobData(record.jobData), returnValue: sanitizeJobData(record.returnValue) };
}
