/**
 * Per-industry feature flags: the feature list and which config categories
 * and tenants related sections each feature owns.
 *
 * Client-safe and pure: type imports only (the registry import-graph guard in
 * `__tests__/industryRegistry.test.ts` covers this file). Server-side feature
 * logic (route map, gate, config filter) lives in `lib/industryFeatures.ts`.
 */

import type { IndustryFeature } from "@moix197/helpers";

export type { IndustryFeature };

export const INDUSTRY_FEATURES = ["billing", "payments", "aiEmail", "gmail", "files", "realtime"] as const satisfies readonly IndustryFeature[];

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
