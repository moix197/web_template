/**
 * Configuration shape for the observability middleware module.
 *
 * Routes opt in to user-activity tracking by adding
 * `observability: { category, action }` to their `routeConfig`.
 *
 * For generic routes that handle multiple categories (e.g. `/create`,
 * `/update`), use `category: "body.category"` — the middleware resolves
 * the actual category from `ctx.body.category` at request time, mirroring
 * the resolver shorthand pattern used in `AuthConfig.permissionsFrom`.
 */
export type ObservabilityConfig = {
    /**
     * Resource category being acted on (e.g. "appointments").
     * Use `"body.category"` for generic routes that receive the category
     * in the request body — resolved at request time by the middleware.
     */
    category: string;
    /** Write action — no "view" action. */
    action: "create" | "update" | "delete" | "customAction";
    /** Optional per-route metadata baked into the activity record. */
    meta?: Record<string, unknown>;
};
