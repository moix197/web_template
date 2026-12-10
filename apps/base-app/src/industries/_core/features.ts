/**
 * Per-industry feature flags: the feature list and which config categories
 * and tenants related sections each feature owns.
 *
 * Client-safe and pure: no imports at all (the registry import-graph guard in
 * `__tests__/industryRegistry.test.ts` covers this file). Server-side feature
 * logic (route map, gate, config filter) lives in `lib/industryFeatures.ts`.
 */

export const INDUSTRY_FEATURES = ["billing", "payments", "aiEmail", "gmail", "files", "realtime"] as const;

/**
 * - `billing`: platform billing (subscriptions, checkout and invoices in the system tenant).
 * - `payments`: the workspace's own customer payments (rows carry the workspace `tenantId`).
 */
export type IndustryFeature = (typeof INDUSTRY_FEATURES)[number];

/** Config categories a feature owns: dropped from a workspace's configs when it lacks the feature. */
export const FEATURE_CATEGORIES: Readonly<Record<IndustryFeature, readonly string[]>> = {
    billing: ["subscriptions"],
    payments: ["plans", "merchantAccounts", "payments", "transactions", "invoices", "checkoutSessions"],
    gmail: ["emailIntegrations", "incomingEmails"],
    aiEmail: ["aiEmailDrafts", "aiContexts", "discardedEmails"],
    files: ["fileSystem"],
    realtime: [],
};

/** `tenants` `forms.update.related` section names a feature owns. */
export const FEATURE_RELATED_ENTRIES: Readonly<Partial<Record<IndustryFeature, readonly string[]>>> = {
    billing: ["subscriptions"],
    payments: ["merchantAccounts"],
};
