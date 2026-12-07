/**
 * Every route-level `rateLimit` policy needs its own bucket prefix.
 *
 * Static scan of the source, not an import of each route: there are ~50
 * route modules and importing them all would need mocks for every db, auth,
 * provider and queue module they pull in. The scan reads every
 * `src/app/api/** /route.ts` found at test time, so a new route is covered
 * without editing this file. A policy whose prefix is not a string literal
 * (in an inline object or `durableIpRateLimit("...")`) fails the test.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_RATE_LIMIT_POLICY } from "@moix197/rate-limit/server";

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

/** Text of the `{...}` starting at `start` (brace-balanced). */
function objectLiteralAt(source: string, start: number): string {
    let depth = 0;
    for (let i = start; i < source.length; i += 1) {
        if (source[i] === "{") depth += 1;
        if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
    }
    return source.slice(start);
}

const STRING = `["'\`]([^"'\`]+)["'\`]`;
const PREFIX_FIELD = new RegExp(`\\bprefix:\\s*${STRING}`);
const DURABLE_CALL = new RegExp(`^durableIpRateLimit\\(\\s*${STRING}`);

/** Prefix of each `rateLimit:` policy in a route source (null = not a literal). */
function routePolicyPrefixes(source: string): Array<string | null> {
    return [...source.matchAll(/\brateLimit:\s*/g)].map((match) => {
        const rest = source.slice(match.index + match[0].length);
        if (rest.startsWith("{")) return objectLiteralAt(rest, 0).match(PREFIX_FIELD)?.[1] ?? null;
        return rest.match(DURABLE_CALL)?.[1] ?? null;
    });
}

/** Every rate-limit prefix literal written anywhere in app / package source. */
function allPrefixLiterals(): string[] {
    const files = [
        ...listFiles(join(APP_ROOT, "src"), isSource),
        ...listFiles(join(REPO_ROOT, "packages"), isSource),
    ];
    const pattern = new RegExp(`(?:\\bprefix:\\s*|durableIpRateLimit\\(\\s*)${STRING}`, "g");
    return files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(pattern)].map((m) => m[1]));
}

const routes = listFiles(API_DIR, (name) => name === "route.ts").map((file) => ({
    route: relative(API_DIR, file).split(sep).join("/"),
    prefixes: routePolicyPrefixes(readFileSync(file, "utf8")),
}));
const policies = routes.flatMap(({ route, prefixes }) => prefixes.map((prefix) => ({ route, prefix })));

describe("route-level rate-limit policies", () => {
    it("are discovered from the route files", () => {
        expect(routes.length).toBeGreaterThan(40);
        expect(policies.map((p) => p.route)).toEqual(
            expect.arrayContaining(["acceptinvite/route.ts", "auth/verify-otp/route.ts", "webhooks/[provider]/route.ts"]),
        );
    });

    it("each declares a literal prefix that is not the global default", () => {
        for (const { route, prefix } of policies) {
            expect(prefix, `${route}: rateLimit prefix must be a string literal`).toEqual(expect.any(String));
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
