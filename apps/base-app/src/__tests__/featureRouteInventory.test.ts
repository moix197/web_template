import { describe, it, expect, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { RequestContext } from "@moix197/next-server";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import {
    ENFORCED_ELSEWHERE,
    PRODUCT_ROUTE_FEATURES,
    ROUTE_FEATURES as CORE_ROUTE_FEATURES,
    featureForRoute,
    featureGateMiddleware,
    type RouteFeature,
} from "@/lib/industryFeatures";

// The app's real routes: its own route folders are in the inventory too. The industries are the example app's.
vi.mock("@moix197/product", async (importActual) => {
    const actual = await importActual<typeof import("@moix197/product")>();
    const example = await import("./exampleApp/settings");
    return { ...actual, settings: { ...actual.settings, industries: example.settings.industries } };
});

// Every API route is mapped to a feature (or "none"), and every feature route
// is actually gated: through customApiHandler (featureGateMiddleware), and
// for in-handler auth either the documented upload exception or an
// exemption below. Read from source: importing the routes pulls the models.

/** Core's routes and the product's (`productRoutes.test.ts` checks the latter further). */
const ROUTE_FEATURES: Readonly<Record<string, RouteFeature>> = { ...CORE_ROUTE_FEATURES, ...PRODUCT_ROUTE_FEATURES };

const API_DIR = path.resolve(__dirname, "../app/api");
const METHOD_EXPORT = /^export\s+(?:async\s+function|const|function)\s+(GET|POST|PUT|PATCH|DELETE)\b(.*)$/gm;
const WRAPPED_EXPORT = /^\s*=\s*(?:customApiHandler|apiHandler)\(/;
const CUSTOM_HANDLER_IMPORT = /import\s*\{[^}]*\bcustomApiHandler\b[^}]*\}\s*from\s*["']@\/lib\/customApiHandler["']/;
const MIDDLEWARE_AUTH = /\bauth\s*:\s*\{/;
const RATE_LIMIT_OPT_OUT = /\brateLimit\s*:\s*false\b/;

/** Feature routes that authenticate in the handler (or not at all), so only the deployment layer runs in middleware. */
const WORKSPACE_LAYER_EXEMPT: Readonly<Record<string, string>> = {
    "webhooks/[provider]": "Signature-verified provider call; per-tenant enforcement is structural (README decision 2).",
    "admin/billing/actions/[action]": "System owner only (requireBillingOperator).",
    "admin/billing/audit-log": "System owner only (requireBillingOperator).",
    "admin/billing/tenant-overview": "System owner only (requireBillingOperator).",
    "admin/billing/tenants": "System owner only (requireBillingOperator).",
    "payments/merchant-accounts/connect": "System owner connecting system-tenant accounts.",
};
const IN_HANDLER_GATED = new Set(["upload"]);
/** Unwrapped feature routes that apply the deployment layer themselves. */
const IN_HANDLER_DEPLOYMENT_GATED = new Set(["email/callback/gmail", "webhooks/gmail/push"]);

function listRouteFolders(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return listRouteFolders(full);
        return entry.name === "route.ts" ? [path.relative(API_DIR, dir).replace(/\\/g, "/")] : [];
    });
}

function isFeatureRoute(feature: RouteFeature | undefined): boolean {
    return feature !== undefined && feature !== "none";
}

function source(route: string): string {
    return readFileSync(path.join(API_DIR, route, "route.ts"), "utf8");
}

/** Every exported method goes through customApiHandler. */
function usesCustomApiHandler(code: string): boolean {
    if (!CUSTOM_HANDLER_IMPORT.test(code)) return false;
    const exports = [...code.matchAll(METHOD_EXPORT)];
    return exports.length > 0 && exports.every(([, , rest]) => WRAPPED_EXPORT.test(rest!));
}

/** Why a feature route escapes the gate, or null when it is gated. */
function ungatedReason(route: string, code: string): string | null {
    if (IN_HANDLER_DEPLOYMENT_GATED.has(route)) {
        return code.includes("refuseUndeployedRoute(req)") ? null : "unwrapped route without its refuseUndeployedRoute call";
    }
    if (ENFORCED_ELSEWHERE[route]) return null;
    if (!usesCustomApiHandler(code)) return "feature route not wrapped by customApiHandler (and not in ENFORCED_ELSEWHERE)";
    if (RATE_LIMIT_OPT_OUT.test(code)) return "feature route opts out with `rateLimit: false`, which skips the middleware chain";
    if (MIDDLEWARE_AUTH.test(code)) return null;
    if (IN_HANDLER_GATED.has(route)) {
        return code.includes(`assertIndustryFeature(userTenant, "${ROUTE_FEATURES[route]}")`)
            ? null
            : "in-handler auth exception without assertIndustryFeature";
    }
    return WORKSPACE_LAYER_EXEMPT[route] ? null : "authenticates in-handler without a workspace-layer check or exemption";
}

describe("ungatedReason", () => {
    const wrapped = `import { customApiHandler as apiHandler } from "@/lib/customApiHandler";\n`;

    it("accepts a wrapped route with middleware auth", () => {
        expect(ungatedReason("fileSystem/delete", `${wrapped}export const POST = apiHandler({ POST: h }, { auth: { action: "delete" } });`)).toBeNull();
    });

    it("flags an unwrapped feature route", () => {
        expect(ungatedReason("payments/checkout", `export async function POST(req: Request) { return h(req); }`)).toMatch(/not wrapped/);
    });

    it("flags one unwrapped method next to a wrapped one", () => {
        const code = `${wrapped}export const POST = apiHandler({ POST: h }, { auth: {} });\nexport async function GET() {}`;
        expect(ungatedReason("payments/checkout", code)).toMatch(/not wrapped/);
    });

    it("flags a rate-limit opt-out on a feature route", () => {
        expect(ungatedReason("payments/checkout", `${wrapped}export const POST = apiHandler({ POST: h }, { auth: {}, rateLimit: false });`)).toMatch(/rateLimit: false/);
    });

    it("flags in-handler auth on a non-exempt feature route", () => {
        expect(ungatedReason("payments/checkout", `${wrapped}export const POST = apiHandler({ POST: h });`)).toMatch(/in-handler/);
    });

    it("flags the upload exception without its assert", () => {
        expect(ungatedReason("upload", `${wrapped}export const POST = apiHandler({ POST: h }, { bodyParse: {} });`)).toMatch(/assertIndustryFeature/);
    });
});

describe("API route feature inventory", () => {
    const routes = listRouteFolders(API_DIR).sort();

    it("finds the route files", () => {
        expect(routes.length).toBeGreaterThan(40);
    });

    it("maps every route folder", () => {
        expect(routes.filter((route) => !(route in ROUTE_FEATURES))).toEqual([]);
    });

    it("has no entry without a route file", () => {
        expect(Object.keys(ROUTE_FEATURES).filter((route) => !routes.includes(route))).toEqual([]);
    });

    it("lists every route outside customApiHandler in ENFORCED_ELSEWHERE, and only those", () => {
        const unwrapped = routes.filter((route) => !usesCustomApiHandler(source(route)));
        expect(unwrapped.sort()).toEqual(Object.keys(ENFORCED_ELSEWHERE).sort());
    });

    it.each(routes.filter((route) => isFeatureRoute(ROUTE_FEATURES[route])))("%s is gated", (route) => {
        expect(ungatedReason(route, source(route))).toBeNull();
    });

    it("keeps exemptions to feature routes", () => {
        for (const route of [...Object.keys(WORKSPACE_LAYER_EXEMPT), ...IN_HANDLER_GATED]) {
            expect(isFeatureRoute(ROUTE_FEATURES[route]), route).toBe(true);
        }
    });
});

/** A concrete URL path served by a route folder (`[x]` -> `x`, `[...x]` -> `x/y`). */
function samplePath(route: string): string {
    return `/api/${route.replace(/\[\.\.\.[^\]]+\]/g, "x/y").replace(/\[[^\]]+\]/g, "x")}`;
}

function gateCtx(path: string, industry: string | null): RequestContext {
    const userTenant: AuthenticatedUserTenant | null = industry
        ? { _id: "ut1", userId: "u1", role: "owner", tenantId: { _id: "t1", industry } }
        : null;
    return {
        requestId: "r1",
        method: "POST",
        req: new Request(`http://localhost${path}`, { method: "POST" }),
        body: null,
        searchParams: new URLSearchParams(),
        startedAt: 0,
        state: new Map(),
        // Auth ran (token) exactly when a membership is given.
        ...(industry ? { userToken: { id: "u1", role: "owner" } as RequestContext["userToken"] } : {}),
        userTenant,
    };
}

// Industries with every feature reach every existing route exactly as before the gate.
describe("existing industries pass the gate on every route", () => {
    const routes = listRouteFolders(API_DIR).sort();

    it.each(routes)("%s resolves to its own entry", (route) => {
        expect(featureForRoute(samplePath(route))).toEqual(ROUTE_FEATURES[route]);
    });

    it.each(routes.filter((route) => route in CORE_ROUTE_FEATURES).flatMap((route) => ["workshop", "kiosk", "system", null].map((industry) => [route, industry] as const)))(
        "%s for %s",
        async (route, industry) => {
            await expect(Promise.resolve(featureGateMiddleware.before?.(gateCtx(samplePath(route), industry), undefined))).resolves.toBeUndefined();
        },
    );
});
