/**
 * Every route-level `rateLimit` policy needs its own bucket prefix.
 *
 * Static scan of the source, not an import of each route: there are ~50
 * route modules and importing them all would need mocks for every db, auth,
 * provider and queue module they pull in. The scan reads every
 * `src/app/api/** /route.ts` found at test time, so a new route is covered
 * without editing this file. The scan (routeRateLimitScan.ts) fails closed:
 * a policy whose prefix is not a quoted string literal (in an inline object
 * or `durableIpRateLimit("...")`), a shorthand / computed `rateLimit`, or a
 * handler config that is not an inline object literal fails the test.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_RATE_LIMIT_POLICY } from "@moix197/rate-limit/server";
import { scanRouteRateLimits } from "./routeRateLimitScan";

const APP_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const REPO_ROOT = join(APP_ROOT, "..", "..");
const API_DIR = join(APP_ROOT, "src", "app", "api");
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "coverage", "__tests__", ".turbo"]);

function listFiles(dir: string, accept: (name: string) => boolean): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : listFiles(full, accept);
        return accept(entry.name) ? [full] : [];
    });
}

const isSource = (name: string) => /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name);

const STRING = `["'\`]([^"'\`]+)["'\`]`;

/** Every rate-limit prefix literal written anywhere in app / package source. */
function allPrefixLiterals(): string[] {
    const files = [
        ...listFiles(join(APP_ROOT, "src"), isSource),
        ...listFiles(join(REPO_ROOT, "packages"), isSource),
    ];
    const pattern = new RegExp(`(?:\\bprefix:\\s*|durableIpRateLimit\\(\\s*)${STRING}`, "g");
    return files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(pattern)].map((m) => m[1]!));
}

const routes = listFiles(API_DIR, (name) => name === "route.ts").map((file) => ({
    route: relative(API_DIR, file).split(sep).join("/"),
    ...scanRouteRateLimits(readFileSync(file, "utf8")),
}));
const policies = routes.flatMap(({ route, prefixes }) => prefixes.map((prefix) => ({ route, prefix })));

describe("route-level rate-limit policies", () => {
    it("are discovered from the route files", () => {
        expect(routes.length).toBeGreaterThan(40);
        expect(policies.map((p) => p.route)).toEqual(
            expect.arrayContaining(["acceptinvite/route.ts", "auth/verify-otp/route.ts", "webhooks/[provider]/route.ts"]),
        );
    });

    it("are all readable: literal prefixes in inline handler configs", () => {
        const unreadable = routes.flatMap(({ route, problems }) => problems.map((problem) => `${route}: ${problem}`));
        expect(unreadable).toEqual([]);
    });

    it("each declares a prefix that is not the global default", () => {
        for (const { route, prefix } of policies) {
            expect(prefix, route).not.toBe("default");
            expect(prefix, route).not.toBe(DEFAULT_RATE_LIMIT_POLICY.prefix);
        }
    });

    // Regression: generateWorkspaceInvite, payments/checkout and pdf/extract
    // all keyed `rl:v1:fixed-window:default:<userTenantId>` (one shared
    // counter with different windows), and webhooks/[provider] shared
    // `...:default:<ip>` with the global 400/min default.
    it("each prefix is used exactly once repo-wide", () => {
        const literals = allPrefixLiterals();
        for (const { route, prefix } of policies) {
            const uses = literals.filter((literal) => literal === prefix).length;
            expect(uses, `${route}: prefix "${prefix}" is used ${uses} times`).toBe(1);
        }
    });
});
