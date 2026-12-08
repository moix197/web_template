/**
 * Fire-and-forget helper that persists a queueJobHistory record for every
 * terminal job state (completed, failed, throttled).
 *
 * Design constraints:
 * - NEVER blocks QueueManager job execution — caller uses `void writeJobHistory(...)`.
 * - Circuit breaker guards the DB write to avoid cascading failures.
 * - All errors are caught and logged — never thrown.
 * - Idempotency: duplicate (jobId + status) pairs are skipped via getDataFromDb check.
 * - PII is stripped from jobData/returnValue via sanitizeObject (jobData also
 *   drops email recipients, magic links, invite URLs and bodies).
 * - Error messages are truncated to 500 chars.
 * - requestId is captured synchronously before any await.
 *
 * DI: accepts deps as a parameter object so tests can inject vi.fn() mocks.
 */

import { logger } from "@moix197/observability/server";
import { sanitizeObject } from "@moix197/observability";
import { readCreateFormFields } from "@moix197/helpers/src/configHelpers/readFormFields";
import type { ForwardedModels, JobStatus, ValidatedFieldDef } from "@moix197/helpers";

const ERROR_MAX_LEN = 500;

// Email job fields that carry recipients, sign-in/invite secrets or bodies.
const JOB_SECRET_FIELDS = ["to", "cc", "bcc", "magicLink", "approveUrl", "html"];

export interface WriteJobHistoryParams {
    jobId: string;
    queueName: string;
    status: JobStatus;
    tenantId?: string;
    requestId?: string;
    durationMs?: number;
    error?: string;
    jobData?: Record<string, unknown>;
    returnValue?: unknown;
}

/**
 * Model registry injected by the host app (`basicModels`), only forwarded to
 * the injected `getDataFromDb` / `addItemToDb`.
 */
export type JobHistoryModels = ForwardedModels;

/** Form field definition read by `@moix197/validation` (shared config type). */
export type JobHistoryFieldDef = ValidatedFieldDef;

/** Config registry injected by the host app (opaque to this package). */
export type JobHistoryConfigs = Record<string, unknown>;

export interface JobHistoryDbRequest {
    category: string;
    models: JobHistoryModels;
    data: Record<string, unknown>;
}

export interface JobHistoryValidationRequest {
    configs: JobHistoryConfigs;
    category: string;
    values: Record<string, unknown>;
    validFields: readonly JobHistoryFieldDef[] | undefined;
    valueType: string;
}

export interface WriteJobHistoryDeps {
    getDataFromDb: (params: JobHistoryDbRequest) => Promise<unknown>;
    addItemToDb: (params: JobHistoryDbRequest) => Promise<unknown>;
    circuitBreaker: { execute: (fn: () => Promise<void>) => Promise<void> };
    validateValues: (
        params: JobHistoryValidationRequest,
    ) => Record<string, unknown>;
    models: JobHistoryModels;
    configs: JobHistoryConfigs;
}

export async function writeJobHistory(
    params: WriteJobHistoryParams,
    deps: WriteJobHistoryDeps,
): Promise<void> {
    // Capture requestId synchronously before any await
    const requestId = params.requestId;

    try {
        // Guard: models must be available
        if (!deps.models || !deps.models.queueJobHistory) {
            logger.warn("[QueueJobHistory] Models not available, skipping write", {
                jobId: params.jobId,
            });
            return;
        }

        // Idempotency: check for existing record with same jobId + status
        const existing = await deps.getDataFromDb({
            category: "queueJobHistory",
            models: deps.models,
            data: { jobId: params.jobId, status: params.status },
        });

        const hasExisting = Array.isArray(existing) ? existing.length > 0 : existing != null;
        if (hasExisting) {
            logger.debug("[QueueJobHistory] Duplicate skipped", {
                jobId: params.jobId,
                status: params.status,
            });
            return;
        }

        // Sanitize PII from job data and return value
        const sanitizedJobData = params.jobData
            ? sanitizeObject(params.jobData, JOB_SECRET_FIELDS)
            : undefined;
        const sanitizedReturnValue = params.returnValue
            ? sanitizeObject(params.returnValue)
            : undefined;

        // Truncate error to 500 chars
        const truncatedError = params.error
            ? String(params.error).slice(0, ERROR_MAX_LEN)
            : undefined;

        const recordValues: Record<string, unknown> = {
            jobId: params.jobId,
            queueName: params.queueName,
            status: params.status,
            tenantId: params.tenantId,
            durationMs: params.durationMs,
            error: truncatedError,
            jobData: sanitizedJobData,
            returnValue: sanitizedReturnValue,
            completedAt: new Date(),
            ...(requestId !== undefined ? { requestId } : {}),
        };

        // Validate values against config before writing
        const validatedValues = deps.validateValues({
            configs: deps.configs,
            category: "queueJobHistory",
            values: recordValues,
            validFields: readCreateFormFields(deps.configs, "queueJobHistory"),
            valueType: "create",
        });

        // Circuit breaker wraps the DB write
        await deps.circuitBreaker.execute(async () => {
            await deps.addItemToDb({
                category: "queueJobHistory",
                models: deps.models,
                data: validatedValues,
            });
        });

        logger.debug("[QueueJobHistory] Record written", {
            jobId: params.jobId,
            status: params.status,
            queueName: params.queueName,
        });
    } catch (err) {
        // Fire-and-forget: swallow all errors, log only
        logger.warn("[QueueJobHistory] Failed to write record", {
            jobId: params.jobId,
            status: params.status,
            error: String(err),
        });
    }
}
