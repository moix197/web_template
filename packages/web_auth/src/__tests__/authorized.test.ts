import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server.js";

vi.mock("next/server", async () => import("next/server.js"));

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
    it.each([[null], [{}], [{ user: null }]])("turns away a request without a session user (%j)", (auth) => {
        expect(authorized({ auth, request: makeRequest("/dashboard/acme") })).toBe(false);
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
