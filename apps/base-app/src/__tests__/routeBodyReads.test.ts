import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// A route that reads the request body itself must do it behind the body cap:
// either every exported method goes through `customApiHandler` (whose compose
// caps the body even without routeConfig), or the body is read with the
// bounded helpers (`readBounded*` / `readWebhookBody`) instead of raw calls.
// Read from source: importing the routes pulls the whole model registry.

const API_DIR = path.resolve(__dirname, "../app/api");
const RAW_BODY_READ = /\b(req|request)\.(json|text|formData|arrayBuffer|blob)\(/;
const METHOD_EXPORT = /^export\s+(?:async\s+function|const|function)\s+(GET|POST|PUT|PATCH|DELETE)\b(.*)$/gm;
const WRAPPED_EXPORT = /^\s*=\s*(?:customApiHandler|apiHandler)\(/;
const CUSTOM_HANDLER_IMPORT = /import\s*\{[^}]*\bcustomApiHandler\b[^}]*\}\s*from\s*["']@\/lib\/customApiHandler["']/;

function listRouteFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return listRouteFiles(full);
        return entry.name === "route.ts" ? [full] : [];
    });
}

/** Why a route's raw body read escapes the cap, or null when it is safe. */
function uncappedBodyReadReason(source: string): string | null {
    if (!RAW_BODY_READ.test(source)) return null;
    if (!CUSTOM_HANDLER_IMPORT.test(source)) return "reads the body raw without importing customApiHandler";
    const unwrapped = [...source.matchAll(METHOD_EXPORT)]
        .filter(([, , rest]) => !WRAPPED_EXPORT.test(rest!))
        .map(([, method]) => method);
    if (unwrapped.length > 0) return `reads the body raw in an unwrapped export (${unwrapped.join(", ")})`;
    return null;
}

describe("uncappedBodyReadReason", () => {
    const wrapped = `import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
async function f(req: Request) { return req.json(); }
export const POST = apiHandler({ POST: f });`;

    it("accepts a raw read behind customApiHandler", () => {
        expect(uncappedBodyReadReason(wrapped)).toBeNull();
    });

    it("flags a raw read in a bare exported function", () => {
        const source = `export async function POST(req: Request) { const b = await req.text(); }`;
        expect(uncappedBodyReadReason(source)).toMatch(/without importing customApiHandler/);
    });

    it("flags a raw read when one exported method skips the wrapper", () => {
        const source = `${wrapped}
export async function GET(req: Request) { return req.arrayBuffer(); }`;
        expect(uncappedBodyReadReason(source)).toMatch(/unwrapped export \(GET\)/);
    });

    it("flags the platform apiHandler (no compose, no cap)", () => {
        const source = `import { apiHandler } from "@moix197/next-server";
export const POST = apiHandler({ POST: async (req: Request) => req.formData() });`;
        expect(uncappedBodyReadReason(source)).not.toBeNull();
    });

    it("accepts bounded helper reads in an unwrapped route", () => {
        const source = `export async function POST(req: Request) { return readBoundedText(req, 1024); }`;
        expect(uncappedBodyReadReason(source)).toBeNull();
    });
});

describe("app/api routes never read a request body past the cap", () => {
    const routes = listRouteFiles(API_DIR);

    it("finds the route files", () => {
        expect(routes.length).toBeGreaterThan(20);
    });

    it.each(routes.map((file) => [path.relative(API_DIR, file), file]))("%s", (_name, file) => {
        expect(uncappedBodyReadReason(readFileSync(file, "utf8"))).toBeNull();
    });
});
