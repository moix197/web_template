import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server.js";

vi.mock("next/server", async () => import("next/server.js"));

import { toSafeRelativePath } from "@moix197/helpers/src/safeRelativePath";
import { REQUEST_PATH_HEADER } from "../requestPath";

type Authorized = (params: { auth: unknown; request: NextRequest }) => unknown;
let authorized: Authorized;

beforeAll(async () => {
    vi.stubEnv("NEXTAUTH_SECRET", "unit-test-secret-0123456789-0123456789");
    const { authConfig } = await import("../server/auth.config");
    authorized = authConfig.callbacks?.authorized as Authorized;
});

const makeRequest = (path: string, headers: Record<string, string> = {}) =>
    new NextRequest(`https://app.example.com${path}`, { headers });

describe("the dashboard gate", () => {
    it.each([[null], [{}], [{ user: null }]])("sends a request without a session user to the login (%j)", (auth) => {
        const response = authorized({ auth, request: makeRequest("/dashboard/acme") }) as Response;
        expect(response.status).toBe(307);
        expect(response.headers.get("x-middleware-next")).toBeNull();
        expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/login");
    });

    it.each(["/dashboard/settings", "/dashboard/acme/projects?_sort=title&page=2"])("the login page can return to %s", (path) => {
        const response = authorized({ auth: null, request: makeRequest(path) }) as Response;
        const login = new URL(response.headers.get("location") ?? "");
        expect(login.origin).toBe("https://app.example.com");
        expect([...login.searchParams.keys()]).toEqual(["callbackUrl"]);
        // What the login page does with it
        expect(toSafeRelativePath(login.searchParams.get("callbackUrl"), "/dashboard")).toBe(path);
    });

    it("tells the page its own path, replacing whatever the client claimed", () => {
        const request = makeRequest("/dashboard/acme/projects?_sort=title", {
            [REQUEST_PATH_HEADER]: "/dashboard/rival",
            cookie: "a=b",
        });
        const response = authorized({ auth: { user: { id: "u1" } }, request }) as Response;

        // Next's convention for request headers a proxy overrides.
        expect(response.headers.get(`x-middleware-request-${REQUEST_PATH_HEADER}`)).toBe("/dashboard/acme/projects?_sort=title");
        expect(response.headers.get("x-middleware-request-cookie")).toBe("a=b");
        expect(response.headers.get("x-middleware-next")).toBe("1");
    });
});
