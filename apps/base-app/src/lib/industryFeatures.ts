/**
 * Per-industry features (`industries/_core/features.ts`) enforced per request:
 * the API route → feature map, feature resolution per industry and per
 * deployment, the `customApiHandler` gate and the config filter.
 *
 * Client-reachable (`data/config/configs.ts` imports the config filter), so it
 * never imports the next-server entry point: its errors are branded next-server
 * "public HTTP errors" (same pattern as `SessionRejectedError` in `@moix197/auth`).
 *
 * Fail closed: legacy, unknown or missing industries have no features, and a
 * pathname with no route entry is refused.
 */
import type { CategoryConfig, CategoryConfigMap, RouteFeature } from "@moix197/helpers";
import type { MiddlewareModule, RequestContext } from "@moix197/next-server";
import { settings } from "@moix197/product";
// Relative imports: `configs.ts` (required by the MCP server without the `@/` alias) imports this file.
import { industryRegistry } from "../industries/registry";
import { resolveFeatures } from "../industries/_core/defineIndustry";
import { listActiveIndustries, SYSTEM_INDUSTRY_KEY } from "../industries/activeIndustries";
import { parseEnabledIndustries } from "../industries/enabledIndustries";
import {
    FEATURE_CATEGORIES,
    FEATURE_RELATED_ENTRIES,
    INDUSTRY_FEATURES,
    type IndustryFeature,
} from "../industries/_core/features";

export type { IndustryFeature, RouteFeature };

/**
 * Every core `app/api/**\/route.ts`, keyed by its folder path under `app/api`
 * (bracket segments kept). `featureRouteInventory.test.ts` fails on a route
 * folder without an entry and on an entry without a route file.
 */
export const ROUTE_FEATURES: Readonly<Record<string, RouteFeature>> = {
    acceptinvite: "none",
    "account/daily-summary": "none",
    "admin/billing/actions/[action]": "billing",
    "admin/billing/audit-log": "billing",
    "admin/billing/tenant-overview": "billing",
    "admin/billing/tenants": "billing",
    "admin/queue": "none",
    "admin/queue/[action]": "none",
    "admin/queue-history": "none",
    "admin/user-activity": "none",
    "admin/workspaces": "none",
    "analytics/track": "none",
    "auth/[...nextauth]": "none",
    "auth/pwa-bridge/complete": "none",
    "auth/pwa-bridge/context": "none",
    "auth/pwa-bridge/create": "none",
    "auth/pwa-bridge/poll": "none",
    "auth/send-magic-link": "none",
    "auth/verify-otp": "none",
    bulkCreate: "none",
    bulkUpdate: "none",
    create: "none",
    "cron/tick": "none",
    delete: "none",
    "email/ai-token-usage": "aiEmail",
    "email/callback/gmail": "gmail",
    "email/connect/gmail": "gmail",
    "email/connect/gmail/claim": "gmail",
    "fileSystem/createFolder": "files",
    "fileSystem/delete": "files",
    "fileSystem/renameItem": "files",
    generateWorkspaceInvite: "none",
    getAssignedItems: "none",
    getBulkData: "none",
    getData: "none",
    getFilteredConfigs: "none",
    getUserTenantForSocket: "realtime",
    "global/data": "none",
    health: "none",
    "health/detailed": "none",
    "health/queue": "none",
    "payments/capture": "payments",
    "payments/checkout": "payments",
    "payments/merchant-accounts/connect": "billing",
    "payments/subscription": "billing",
    "pdf/extract-and-update": "files",
    "realtime/sessions": "none",
    "subscriptions/cancel-scheduled": "billing",
    "unsubscribe/daily-summary": "none",
    update: "none",
    upload: "files",
    // Platform billing (system-tenant account) or a workspace's own payments (README decision 2).
    "webhooks/[provider]": ["billing", "payments"],
    "webhooks/gmail/push": "gmail",
    workspaceIndustries: "none",
};

/** The product's own routes. The prefix keeps them under `api/product/`: none can change a core entry. */
export const PRODUCT_ROUTE_FEATURES: Readonly<Record<string, RouteFeature>> = Object.fromEntries(
    Object.entries(settings.routes ?? {}).map(([route, feature]) => [`product/${route}`, feature]),
);

const ALL_ROUTE_FEATURES = { ...PRODUCT_ROUTE_FEATURES, ...ROUTE_FEATURES };

/** Routes that do not use `customApiHandler` (the gate never runs there), and why that is safe. */
export const ENFORCED_ELSEWHERE: Readonly<Record<string, string>> = {
    "webhooks/gmail/push":
        "Pub/Sub push: calls refuseUndeployedRoute itself (404 without gmail); dropped per tenant in the ingest worker (industry-features C03).",
    "email/callback/gmail":
        "OAuth callback: calls refuseUndeployedRoute itself (404 without gmail); its signed state is minted only by the gated connect route.",
    "realtime/sessions": "Server-to-server liveness check with no workspace data (mapped to none).",
    "auth/[...nextauth]": "NextAuth handler (mapped to none).",
    "cron/tick": "CRON_SECRET bearer endpoint; jobs check tenant features themselves (mapped to none).",
    health: "Liveness probe (mapped to none).",
    "health/detailed": "HEALTH_SECRET bearer endpoint (mapped to none).",
    "health/queue": "HEALTH_SECRET bearer endpoint (mapped to none).",
};

const NO_FEATURES: ReadonlySet<IndustryFeature> = new Set();

/** Single source shared with the client-safe `industries/featureKeys.ts`. */
export { listActiveIndustries };

/** Features some non-system industry among `enabled` (registry keys) has. */
function featuresOfEnabled(enabled: ReadonlySet<string>): ReadonlySet<IndustryFeature> {
    const workspaces = industryRegistry.list.filter((entry) => enabled.has(entry.key) && entry.key !== SYSTEM_INDUSTRY_KEY);
    return new Set(INDUSTRY_FEATURES.filter((feature) => workspaces.some((entry) => resolveFeatures(entry).has(feature))));
}

/** Features some non-system industry of the deployment has. */
export function deploymentFeatures(): ReadonlySet<IndustryFeature> {
    return featuresOfEnabled(new Set(listActiveIndustries().map((entry) => entry.key)));
}

/**
 * `deploymentFeatures()` for an explicit env map (never reads `process.env`).
 * `null` when `ENABLED_INDUSTRIES` is invalid; the `enabled-industries` env rule reports that.
 */
export function deploymentFeaturesFromEnv(env: Readonly<Record<string, string | undefined>>): ReadonlySet<IndustryFeature> | null {
    try {
        return featuresOfEnabled(parseEnabledIndustries(env.ENABLED_INDUSTRIES, industryRegistry.keys));
    } catch {
        return null;
    }
}

/** Known (registry, so non-legacy) and enabled on this deployment (`ENABLED_INDUSTRIES`). */
export function isIndustryAvailable(key: string | null | undefined): boolean {
    return !!key && listActiveIndustries().some((entry) => entry.key === key);
}

/** Known (a registry entry) but outside the deployment subset. Legacy and unknown keys are not. */
export function isIndustryDisabled(key: string | null | undefined): boolean {
    return !!key && !!industryRegistry.byKey[key] && !isIndustryAvailable(key);
}

/** An industry's features. Legacy, unknown, disabled or missing keys have none; `system` has the deployment's. */
export function getIndustryFeatures(key: string | null | undefined): ReadonlySet<IndustryFeature> {
    if (!key) return NO_FEATURES;
    if (key === SYSTEM_INDUSTRY_KEY) return deploymentFeatures();
    const entry = listActiveIndustries().find((candidate) => candidate.key === key);
    return entry ? resolveFeatures(entry) : NO_FEATURES;
}

export function industryHasFeature(key: string | null | undefined, feature: IndustryFeature): boolean {
    return getIndustryFeatures(key).has(feature);
}

export function deploymentHasFeature(feature: IndustryFeature): boolean {
    return deploymentFeatures().has(feature);
}

/** `unknown` for legacy and unknown keys: they stay subject to the billing freeze. */
export function billingMode(key: string | null | undefined): "on" | "off" | "unknown" {
    if (!key || !industryRegistry.byKey[key]) return "unknown";
    return industryHasFeature(key, "billing") ? "on" : "off";
}

// Same registry symbol as next-server's PUBLIC_HTTP_ERROR_BRAND: this
// client-reachable module must not import the next-server entry point.
const PUBLIC_HTTP_ERROR_BRAND = Symbol.for("@moix197/next-server/publicHttpError");

/** 404: the deployment lacks the feature. 403: the workspace's industry lacks it. */
export class FeatureNotEnabledError extends Error {
    readonly [PUBLIC_HTTP_ERROR_BRAND] = true as const;
    readonly expose = true;
    readonly code = "feature_not_enabled";
    readonly translationKey = "errors.featureNotEnabled";

    constructor(readonly statusCode: 403 | 404) {
        super("This feature is not enabled for this workspace.");
        this.name = "FeatureNotEnabledError";
    }
}

/** The workspace layer: throws 403 unless the membership's industry has the feature. */
export function assertIndustryFeature(
    userTenant: { tenantId?: { industry?: string | null } | null } | null | undefined,
    feature: IndustryFeature,
): void {
    if (!industryHasFeature(userTenant?.tenantId?.industry, feature)) throw new FeatureNotEnabledError(403);
}

function segmentMatches(pattern: string, segment: string | undefined): boolean {
    return (pattern.startsWith("[") && pattern.endsWith("]")) || pattern === segment;
}

/** `[x]` matches one segment, `[...x]` the rest (one or more). */
function routeKeyMatches(key: string, segments: readonly string[]): boolean {
    const parts = key.split("/");
    if (parts.at(-1)?.startsWith("[...")) {
        const fixed = parts.slice(0, -1);
        return segments.length > fixed.length && fixed.every((part, i) => segmentMatches(part, segments[i]));
    }
    return parts.length === segments.length && parts.every((part, i) => segmentMatches(part, segments[i]));
}

/** Next.js precedence, one digit per segment: static, then `[x]`, then `[...x]`. So `visits/[id]` comes before `[kind]/today`. */
function routeKeyRank(key: string): string {
    return key.split("/").map((segment) => (segment.includes("[...") ? 2 : segment.startsWith("[") ? 1 : 0)).join("");
}

const ROUTE_KEYS_BY_PRECEDENCE = Object.keys(ALL_ROUTE_FEATURES).sort((a, b) => routeKeyRank(a).localeCompare(routeKeyRank(b)));

/** The route entry for an `/api/...` pathname; `undefined` when no route file matches. */
export function featureForRoute(pathname: string): RouteFeature | undefined {
    const routePath = /^\/api\/(.+?)\/?$/.exec(pathname)?.[1];
    if (routePath === undefined) return undefined;
    const segments = routePath.split("/");
    const key = ROUTE_KEYS_BY_PRECEDENCE.find((candidate) => routeKeyMatches(candidate, segments));
    return key === undefined ? undefined : ALL_ROUTE_FEATURES[key];
}

function routeFeatureList(feature: RouteFeature): readonly IndustryFeature[] {
    if (feature === "none") return [];
    return typeof feature === "string" ? [feature] : feature;
}

/**
 * The deployment layer: 404 when the pathname has no route entry or no route
 * feature is in the deployment (covers unauthenticated webhooks and callbacks).
 * Returns the route's features (empty for `"none"`).
 */
export function assertRouteDeployed(url: string): readonly IndustryFeature[] {
    const routeFeature = featureForRoute(new URL(url).pathname);
    if (routeFeature === undefined) throw new FeatureNotEnabledError(404);
    const features = routeFeatureList(routeFeature);
    if (features.length > 0 && !features.some(deploymentHasFeature)) throw new FeatureNotEnabledError(404);
    return features;
}

/**
 * Runs right after `authMiddleware` on every `customApiHandler` route: the
 * deployment layer (`assertRouteDeployed`), then, when auth ran, 403 unless
 * it resolved a membership whose industry has one of the route's features
 * (fail closed: auth without a membership is refused). Routes without
 * middleware auth get the deployment layer only. Never depends on
 * permissions (owners hold `"*"`).
 */
export const featureGateMiddleware: MiddlewareModule = {
    name: "featureGate",
    before(ctx: RequestContext) {
        const features = assertRouteDeployed(ctx.req.url);
        if (features.length === 0 || (!ctx.userToken && !ctx.userTenant)) return;
        const industry = ctx.userTenant?.tenantId?.industry;
        if (!features.some((feature) => industryHasFeature(industry, feature))) {
            throw new FeatureNotEnabledError(403);
        }
    },
};

function withoutRelatedEntries(tenants: CategoryConfig, names: ReadonlySet<string>): CategoryConfig {
    const update = tenants.forms?.update;
    if (!update?.related || names.size === 0) return tenants;
    const related = update.related.filter((entry) => !names.has(entry.name));
    return { ...tenants, forms: { ...tenants.forms, update: { ...update, related } } };
}

/**
 * A copy of `configs` without the categories (and `tenants` related sections)
 * of features the industry lacks. Unchanged configs keep their identity;
 * the shared config objects are never mutated.
 */
export function filterConfigsByFeatures(configs: CategoryConfigMap, industry: string): CategoryConfigMap {
    const features = getIndustryFeatures(industry);
    const missing = INDUSTRY_FEATURES.filter((feature) => !features.has(feature));
    const droppedCategories = new Set(missing.flatMap((feature) => FEATURE_CATEGORIES[feature]));
    const droppedRelated = new Set(missing.flatMap((feature) => FEATURE_RELATED_ENTRIES[feature] ?? []));
    const filtered: Record<string, CategoryConfig | undefined> = {};
    for (const [key, config] of Object.entries(configs)) {
        if (droppedCategories.has(key)) continue;
        filtered[key] = key === "tenants" && config ? withoutRelatedEntries(config, droppedRelated) : config;
    }
    return filtered;
}
