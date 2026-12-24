import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { RouteConfig } from "@moix197/next-server";
import { featureForRoute, PRODUCT_ROUTE_FEATURES, ROUTE_FEATURES } from "@/lib/industryFeatures";

// The app's real settings, not the empty ones core's tests get
vi.unmock("@moix197/product");

// The product's own API routes: each method goes through `customApiHandler` with
// sign-in, workspace, permission and rate limit, and each folder is in `settings.routes`.

const m = vi.hoisted(() => ({ wrapped: new WeakMap<object, { methods: string[]; config?: unknown }>() }));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler(handlers: object, config?: unknown) {
        const handler = async () => new Response();
        m.wrapped.set(handler, { methods: Object.keys(handlers), config });
        return handler;
    },
}));

const APP = path.resolve(__dirname, "../app");
const PRODUCT_API = path.join(APP, "api/product");
const ROUTE_FILE = /^route\.(ts|tsx|js|jsx|mjs|cjs)$/;
const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

function listFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === "node_modules" ? [] : listFiles(file);
        return [file];
    });
}

function configProblems(config: RouteConfig | undefined): string[] {
    const auth = config?.auth;
    if (!auth) return ["has no `auth`: anyone could call it"];
    return [
        ...(auth.tenantIdFrom ? [] : ["has no `auth.tenantIdFrom`: no workspace is checked"]),
        ...(auth.requiredPermissions?.length || auth.permissionsFrom ? [] : ["asks for no permission"]),
        ...(auth.secret !== undefined || auth.models !== undefined || auth.populate !== undefined ? ["replaces parts of the sign-in check"] : []),
        ...(config.rateLimit === false ? ["switches the rate limit off"] : []),
    ];
}

/** What is wrong with a loaded route module; empty when every method is protected. */
function routeProblems(route: Record<string, unknown>): string[] {
    const methods = METHODS.filter((method) => route[method] !== undefined);
    if (methods.length === 0) return ["exports no method"];
    return methods.flatMap((method) => {
        const handler = route[method];
        const wrapper = typeof handler === "function" ? m.wrapped.get(handler) : undefined;
        if (!wrapper?.methods.includes(method)) return [`${method} does not go through customApiHandler`];
        return configProblems(wrapper.config as RouteConfig | undefined).map((problem) => `${method} ${problem}`);
    });
}

describe("the check itself", async () => {
    const { customApiHandler } = await import("@/lib/customApiHandler");
    const handler = async () => ({});
    const auth = { action: "read", requiredPermissions: ["visits:read"], tenantIdFrom: "searchParams.activeTenantId" } as const;
    const wrap = (config?: unknown) => ({ GET: customApiHandler({ GET: handler }, config as RouteConfig) });

    it("accepts a protected route", () => {
        expect(routeProblems(wrap({ auth: { ...auth, requiredPermissions: ["visits:read"] } }))).toEqual([]);
        expect(routeProblems({ ...wrap({ auth: { action: "read", permissionsFrom: "query.category", tenantIdFrom: () => "x" } }), dynamic: "force-dynamic" })).toEqual([]);
    });

    it.each<[string, Record<string, unknown>, RegExp]>([
        ["a bare handler", { GET: handler }, /customApiHandler/],
        ["one bare method next to a wrapped one", { ...wrap({ auth }), POST: handler }, /^POST does not/],
        ["a wrapper without that method", { POST: wrap({ auth }).GET }, /^POST does not/],
        ["no settings", wrap(), /has no `auth`/],
        ["no workspace", wrap({ auth: { ...auth, tenantIdFrom: undefined } }), /tenantIdFrom/],
        ["no permission", wrap({ auth: { ...auth, requiredPermissions: [] } }), /no permission/],
        ["other models", wrap({ auth: { ...auth, models: {} } }), /sign-in check/],
        ["no rate limit", wrap({ auth, rateLimit: false }), /rate limit off/],
        ["nothing exported", {}, /no method/],
    ])("refuses %s", (_name, route, problem) => {
        const problems = routeProblems(route);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(problem);
    });
});

describe("the product's routes", () => {
    const files = listFiles(PRODUCT_API).filter((file) => ROUTE_FILE.test(path.basename(file)));
    const folderOf = (file: string) => path.relative(path.join(APP, "api"), path.dirname(file)).replace(/\\/g, "/");

    it("are all protected", async () => {
        const problems: string[] = [];
        for (const file of files) {
            const route = (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
            problems.push(...routeProblems(route).map((problem) => `${folderOf(file)}: ${problem}`));
        }
        expect(problems).toEqual([]);
    });

    it("are exactly the ones in `settings.routes`", () => {
        expect(files.map(folderOf).sort()).toEqual(Object.keys(PRODUCT_ROUTE_FEATURES).sort());
    });

    it("live under api/product/, and server actions, which skip every check, are not used", () => {
        const pages = listFiles(path.join(APP, "(product)"));
        expect(pages.filter((file) => ROUTE_FILE.test(path.basename(file)))).toEqual([]);
        const sources = [...pages, ...listFiles(PRODUCT_API), ...listFiles(path.resolve(APP, "../../../../packages/product"))];
        const withActions = sources.filter((file) => /\.[cm]?[jt]sx?$/.test(file) && /["']use server["']/.test(readFileSync(file, "utf8")));
        expect(withActions).toEqual([]);
    });
});

describe("product route features", () => {
    it("cannot reach a core route and stay closed when not listed", async () => {
        vi.resetModules();
        vi.doMock("@moix197/product", async (importActual) => ({
            ...(await importActual<object>()),
            settings: { routes: { create: "billing", "visits/[id]": "files", "../update": "files" } },
        }));
        const features = await import("@/lib/industryFeatures");
        vi.doUnmock("@moix197/product");
        expect(features.featureForRoute("/api/create")).toBe(ROUTE_FEATURES.create);
        expect(features.featureForRoute("/api/update")).toBe(ROUTE_FEATURES.update);
        expect(features.featureForRoute("/api/product/visits/7")).toBe("files");
        expect(features.featureForRoute("/api/product/other")).toBeUndefined();
        expect(featureForRoute("/api/product/visits/7")).toBe(PRODUCT_ROUTE_FEATURES["product/visits/[id]"]);
    });
});
