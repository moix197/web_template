/**
 * Observability MiddlewareModule — records user activity for routes
 * that opt in via `routeConfig.observability`.
 *
 * Lifecycle:
 * - `before`: stashes `category` and `action` onto `ctx.state` for
 *   downstream hooks to read if needed.
 * - `after`: writes an activity record fire-and-forget. The API handler turns
 *   thrown errors into a response, so refused and failed writes arrive here
 *   too: `outcome` comes from the response status.
 * - `error`: a later module threw (e.g. rate limit); same record plus sanitized error
 *   metadata. Never re-throws — `writeUserActivity` swallows all errors
 *   internally, and this hook itself is wrapped in try/catch as an
 *   additional safety layer.
 *
 * IMPORTANT: `ctx.requestId`, `ctx.tenantId`, and `ctx.userTenantId`
 * are captured synchronously at the top of `after`/`error` BEFORE any
 * `await`. The ALS scope may no longer be active by the time the
 * fire-and-forget write continuation runs.
 */

import type { RequestContext as ServerRequestContext } from "@moix197/next-server";
import type { ObservabilityConfig } from "./types";
import {
    activityOutcomeFromStatus,
    ActivityOutcomeValues,
    type ActivityOutcome,
} from "@moix197/helpers/src/types/statusTypes";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { writeUserActivity, type WriteUserActivityDeps } from "./writeUserActivity";
import { sanitizeObject } from "../sanitize";
import { logger } from "../logger";

/**
 * The runner in `packages/next-server/src/middleware/runner.ts` calls
 * `after(ctx, result, cfg)` and `error(ctx, err, cfg)`; `ctx` is the
 * next-server `RequestContext` (type-only import, no runtime cycle); only
 * the fields this middleware reads are required.
 */
export type RequestContext = Pick<
    ServerRequestContext,
    "requestId" | "startedAt" | "body" | "tenantId" | "userTenantId" | "userTenant" | "state"
>;

export interface ObservabilityMiddlewareDeps {
    writeActivityDeps: WriteUserActivityDeps;
}

/** Membership `userId` may be a string or an ObjectId; the record stores a string. */
function resolveUserId(ctx: RequestContext): string | undefined {
    const userId = ctx.userTenant?.userId;
    return userId == null ? undefined : String(userId);
}

/**
 * Resolves the category from config, supporting the `"body.category"`
 * resolver shorthand for generic routes (e.g. `/create`, `/update`).
 */
function resolveCategory(cfg: ObservabilityConfig, ctx: RequestContext): string {
    if (cfg.category === "body.category") {
        const body = ctx.body;
        const category =
            typeof body === "object" && body !== null && "category" in body
                ? body.category
                : undefined;
        return typeof category === "string" && category.trim() ? category : "unknown";
    }
    return cfg.category;
}

/** `ctx.state` key a route sets when a 2xx answer hides failed items (bulk writes). */
export const ACTIVITY_OUTCOME_STATE_KEY = "observability.outcome";

function outcomeOfResult(ctx: RequestContext, result: unknown): ActivityOutcome {
    const fromStatus = result instanceof Response ? activityOutcomeFromStatus(result.status) : "success";
    if (fromStatus !== "success") return fromStatus;
    const reported = ctx.state.get(ACTIVITY_OUTCOME_STATE_KEY);
    return ActivityOutcomeValues.find((value) => value === reported) ?? "success";
}

/** User-facing errors carry `statusCode`; anything else is a server failure. */
function outcomeOfError(err: unknown): ActivityOutcome {
    const status = readProperty(err, "statusCode");
    return activityOutcomeFromStatus(typeof status === "number" && status >= 400 ? status : 500);
}

/**
 * Creates the observability middleware module with injected dependencies.
 * The factory pattern allows tests to inject mock deps while production
 * code passes real DB functions.
 */
export function createObservabilityMiddleware(deps: ObservabilityMiddlewareDeps) {
    return {
        name: "observability" as const,

        before(ctx: RequestContext, cfg: ObservabilityConfig): void {
            const category = resolveCategory(cfg, ctx);
            ctx.state.set("observability.category", category);
            ctx.state.set("observability.action", cfg.action);
        },

        after(ctx: RequestContext, result: unknown, cfg: ObservabilityConfig): void {
            // Capture values synchronously BEFORE any await
            const requestId = ctx.requestId;
            const tenantId = ctx.tenantId;
            const userTenantId = ctx.userTenantId;
            const userId = resolveUserId(ctx);
            const durationMs = Date.now() - ctx.startedAt;
            const category = resolveCategory(cfg, ctx);

            // Fire-and-forget — do not await
            void writeUserActivity(
                {
                    requestId,
                    tenantId,
                    userTenantId,
                    userId,
                    category,
                    action: cfg.action,
                    durationMs,
                    outcome: outcomeOfResult(ctx, result),
                    metadata: cfg.meta,
                },
                deps.writeActivityDeps,
            );
        },

        error(ctx: RequestContext, err: unknown, cfg: ObservabilityConfig): void {
            // Capture values synchronously BEFORE any await
            const requestId = ctx.requestId;
            const tenantId = ctx.tenantId;
            const userTenantId = ctx.userTenantId;
            const userId = resolveUserId(ctx);
            const durationMs = Date.now() - ctx.startedAt;
            const category = resolveCategory(cfg, ctx);

            // Sanitize error info
            const errorMeta: Record<string, unknown> = {
                ...(cfg.meta ?? {}),
                error: sanitizeObject({
                    message: err instanceof Error ? err.message : String(err),
                    name: err instanceof Error ? err.name : "Error",
                }),
            };

            try {
                // Fire-and-forget — do not await
                void writeUserActivity(
                    {
                        requestId,
                        tenantId,
                        userTenantId,
                        userId,
                        category,
                        action: cfg.action,
                        durationMs,
                        outcome: outcomeOfError(err),
                        metadata: errorMeta,
                    },
                    deps.writeActivityDeps,
                );
            } catch (writeErr) {
                // Defensive — writeUserActivity already swallows errors,
                // but the module must never throw from error() to avoid
                // masking the original error.
                logger.warn("[ObservabilityMiddleware] error hook write failed", {
                    error: String(writeErr),
                });
            }
        },
    };
}
