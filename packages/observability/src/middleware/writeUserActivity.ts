/**
 * Fire-and-forget helper that persists a userActivity record for each
 * API request that opts into observability via routeConfig.observability.
 *
 * Design constraints (mirrors writeJobHistory):
 * - NEVER blocks the route handler — caller uses `void writeUserActivity(...)`.
 * - Circuit breaker guards the DB write to avoid cascading failures.
 * - All errors are caught and logged — never thrown.
 * - Idempotency: duplicate (requestId + category + action) tuples are skipped.
 * - `source` defaults to "server" if not provided by the caller.
 * - requestId is passed in by the middleware (captured synchronously before await).
 *
 * DI: accepts deps as a parameter object so tests can inject vi.fn() mocks.
 */

import { logger } from "../logger";
import { readCreateFormFields } from "@moix197/helpers/src/configHelpers/readFormFields";
import type { ValidatedFieldDef } from "@moix197/helpers/src/types/config/configFieldTypes";
import type { ActivityOutcome } from "@moix197/helpers/src/types/statusTypes";
import type { ForwardedModels } from "@moix197/helpers/src/types/modelTypes";

export interface WriteUserActivityParams {
    requestId?: string;
    tenantId?: string;
    userTenantId?: string;
    userId?: string;
    category: string;
    action: string;
    source?: "server" | "client"; // defaults to "server" if not provided
    durationMs?: number;
    /** Unset for client events: only the server knows how a write ended. */
    outcome?: ActivityOutcome;
    metadata?: Record<string, unknown>;
}

/**
 * Model registry injected by the host app (`basicModels`), only forwarded to
 * the injected `getDataFromDb` / `addItemToDb`.
 */
export type ActivityModels = ForwardedModels;

/** Form field definition read by `@moix197/validation` (shared config type). */
export type ActivityFieldDef = ValidatedFieldDef;

/** Config registry injected by the host app (opaque to this package). */
export type ActivityConfigs = Record<string, unknown>;

export interface ActivityDbRequest {
    category: string;
    models: ActivityModels;
    data: Record<string, unknown>;
}

export interface ActivityValidationRequest {
    configs: ActivityConfigs;
    category: string;
    values: Record<string, unknown>;
    validFields: readonly ActivityFieldDef[] | undefined;
    valueType: string;
}

export interface WriteUserActivityDeps {
    getDataFromDb: (params: ActivityDbRequest) => Promise<unknown>;
    addItemToDb: (params: ActivityDbRequest) => Promise<unknown>;
    circuitBreaker: { execute: (fn: () => Promise<void>) => Promise<void> };
    validateValues: (
        params: ActivityValidationRequest,
    ) => Record<string, unknown>;
    models: ActivityModels;
    configs: ActivityConfigs;
}

export async function writeUserActivity(
    params: WriteUserActivityParams,
    deps: WriteUserActivityDeps,
): Promise<void> {
    // requestId is already captured synchronously by the middleware caller
    const requestId = params.requestId;

    try {
        // Guard: models must be available
        if (!deps.models || !deps.models.userActivity) {
            logger.warn("[UserActivity] Models not available, skipping write", {
                category: params.category,
                action: params.action,
            });
            return;
        }

        // The record needs a tenant. Without one (creating a first workspace) the
        // write could only fail, and enough failures open the shared breaker.
        if (!params.tenantId) {
            logger.debug("[UserActivity] No tenant, skipping write", {
                category: params.category,
                action: params.action,
            });
            return;
        }

        // Idempotency: check for existing record with same requestId + category + action
        if (requestId) {
            const existing = await deps.getDataFromDb({
                category: "userActivity",
                models: deps.models,
                data: {
                    requestId,
                    category: params.category,
                    action: params.action,
                },
            });

            const hasExisting = Array.isArray(existing)
                ? existing.length > 0
                : existing != null;
            if (hasExisting) {
                logger.debug("[UserActivity] Duplicate skipped", {
                    requestId,
                    category: params.category,
                    action: params.action,
                });
                return;
            }
        }

        // Optional values are left out when unset: validation refuses a present `undefined`.
        const recordValues: Record<string, unknown> = {
            category: params.category,
            action: params.action,
            source: params.source ?? "server",
            ...(params.durationMs !== undefined ? { durationMs: params.durationMs } : {}),
            ...(params.outcome ? { outcome: params.outcome } : {}),
            ...(params.metadata !== undefined ? { metadata: params.metadata } : {}),
            recordedAt: new Date(),
            tenantId: params.tenantId,
            ...(params.userTenantId
                ? { userTenantId: params.userTenantId }
                : {}),
            ...(params.userId ? { userId: params.userId } : {}),
            ...(requestId !== undefined ? { requestId } : {}),
        };

        // Validate values against config before writing
        const validatedValues = deps.validateValues({
            configs: deps.configs,
            category: "userActivity",
            values: recordValues,
            validFields: readCreateFormFields(deps.configs, "userActivity"),
            valueType: "create",
        });

        // Circuit breaker wraps the DB write
        await deps.circuitBreaker.execute(async () => {
            await deps.addItemToDb({
                category: "userActivity",
                models: deps.models,
                data: validatedValues,
            });
        });

        logger.debug("[UserActivity] Record written", {
            category: params.category,
            action: params.action,
            requestId,
        });
    } catch (err) {
        // Fire-and-forget: swallow all errors, log only
        logger.warn("[UserActivity] Failed to write record", {
            category: params.category,
            action: params.action,
            error: String(err),
        });
    }
}
