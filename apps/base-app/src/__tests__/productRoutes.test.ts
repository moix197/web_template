import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { RouteConfig } from "@moix197/next-server";
import { featureForRoute, PRODUCT_ROUTE_FEATURES, ROUTE_FEATURES } from "@/lib/industryFeatures";

// The app's real settings, not the empty ones core's tests get
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");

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
/** Other files Next.js serves by name; none of them runs the checks. */
const SERVED_FILE = /^(page|layout|template|default|loading|error|not-found|icon\d*|apple-icon\d*|opengraph-image\d*|twitter-image\d*|favicon|sitemap|robots|manifest)\./;
/** `(group)`, `@slot`, `_private` and `[[...x]]` folders: the address is not the folder path, so its entry would not match. */
const UNSUPPORTED_FOLDER = /(^|\/)([(@_]|\[\[)/;
const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

function listFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === "node_modules" ? [] : listFiles(file);
        return [file];
    });
}

function asksForPermission({ requiredPermissions, permissionsFrom }: NonNullable<RouteConfig["auth"]>): boolean {
    // A list wins over `permissionsFrom`, also an empty one. A function could answer with no permission at all.
    return requiredPermissions === undefined ? typeof permissionsFrom === "string" : requiredPermissions.length > 0;
}

function configProblems(config: RouteConfig | undefined): string[] {
    const auth = config?.auth;
    if (!auth) return ["has no `auth`: anyone could call it"];
    return [
        ...(auth.tenantIdFrom ? [] : ["has no `auth.tenantIdFrom`: no workspace is checked"]),
        ...(asksForPermission(auth) ? [] : ["asks for no permission (list them, or use \"body.category\" / \"query.category\")"]),
        ...(auth.secret !== undefined || auth.models !== undefined || auth.populate !== undefined ? ["replaces parts of the sign-in check"] : []),
        ...(config.rateLimit === false ? ["switches the rate limit off"] : []),
        ...(config.rateLimit && "observe" in config.rateLimit && config.rateLimit.observe ? ["only watches the rate limit"] : []),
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
        ["a function that may ask for nothing", wrap({ auth: { ...auth, requiredPermissions: undefined, permissionsFrom: () => [] } }), /no permission/],
        ["an empty list, which wins over the category", wrap({ auth: { ...auth, requiredPermissions: [], permissionsFrom: "query.category" } }), /no permission/],
        ["other models", wrap({ auth: { ...auth, models: {} } }), /sign-in check/],
        ["no rate limit", wrap({ auth, rateLimit: false }), /rate limit off/],
        ["a rate limit that refuses nobody", wrap({ auth, rateLimit: { limit: 5, windowMs: 1000, observe: true } }), /only watches/],
        ["nothing exported", {}, /no method/],
    ])("refuses %s", (_name, route, problem) => {
        const problems = routeProblems(route);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(problem);
    });
});

describe("the names it looks for", () => {
    it.each(["page.tsx", "icon.png", "icon2.tsx", "opengraph-image.tsx", "sitemap.ts"])("refuses the file %s", (name) => expect(name).toMatch(SERVED_FILE));
    it.each(["pageSize.ts", "route.ts", "README.md"])("allows the file %s", (name) => expect(name).not.toMatch(SERVED_FILE));
    it.each(["product/(admin)/visits", "product/_x", "product/@x", "product/[[...x]]"])("refuses the folder %s", (folder) => expect(folder).toMatch(UNSUPPORTED_FOLDER));
    it.each(["product/visits/[id]", "product/files/[...path]"])("allows the folder %s", (folder) => expect(folder).not.toMatch(UNSUPPORTED_FOLDER));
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
    }, 30_000); // loads every real route module: over the default 5 s when the whole suite runs

    it("are plain route files in folders whose path is the address", () => {
        const served = listFiles(PRODUCT_API).filter((file) => SERVED_FILE.test(path.basename(file)));
        expect(served).toEqual([]);
        expect(files.map(folderOf).filter((folder) => UNSUPPORTED_FOLDER.test(folder))).toEqual([]);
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
            settings: { routes: { "[kind]/today": "billing", create: "billing", "rooms/[...rest]": "none", "visits/[id]": "files", "../update": "files" } },
        }));
        const features = await import("@/lib/industryFeatures");
        vi.doUnmock("@moix197/product");
        expect(features.featureForRoute("/api/create")).toBe(ROUTE_FEATURES.create);
        expect(features.featureForRoute("/api/update")).toBe(ROUTE_FEATURES.update);
        expect(features.featureForRoute("/api/product/visits/7")).toBe("files");
        expect(features.featureForRoute("/api/product/other")).toBeUndefined();
        // As Next.js chooses: the first segment decides before the later ones
        expect(features.featureForRoute("/api/product/visits/today")).toBe("files");
        expect(features.featureForRoute("/api/product/rooms/today")).toBe("none");
        expect(features.featureForRoute("/api/product/halls/today")).toBe("billing");
        expect(featureForRoute("/api/product/visits/7")).toBe(PRODUCT_ROUTE_FEATURES["product/visits/[id]"]);
    });
});
