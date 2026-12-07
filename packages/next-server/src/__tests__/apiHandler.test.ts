import { describe, it, expect } from "vitest";
import { NextResponse } from "next/server";
import { apiHandler } from "../api/handlers/handler";
import { UserFacingError } from "../api/handlers/UserFacingError";
import { PUBLIC_HTTP_ERROR_BRAND } from "../api/handlers/publicHttpError";

function makeRequest(method = "POST", url = "https://example.com/api/test"): Request {
    return new Request(url, { method });
}

describe("apiHandler — plain object return", () => {
    it("wraps a plain-object result in { err: false, ...result }", async () => {
        const handler = apiHandler({
            POST: async () => ({ message: "created", id: "abc123" }),
        });

        const res = await handler(makeRequest("POST"));

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toEqual({ err: false, message: "created", id: "abc123" });
    });

    it("wraps an empty-object result in { err: false }", async () => {
        const handler = apiHandler({
            POST: async () => ({}),
        });

        const res = await handler(makeRequest("POST"));
        const body = await res.json();
        expect(body).toEqual({ err: false });
    });
});

describe("apiHandler — Response pass-through", () => {
    it("returns a raw Response unchanged (status, headers, body all preserved)", async () => {
        const customBody = JSON.stringify({ status: "accepted" });
        const customResponse = new Response(customBody, {
            status: 200,
            headers: {
                "Content-Type": "application/json",
                "X-Custom-Header": "custom-value",
            },
        });

        const handler = apiHandler({
            GET: async () => customResponse,
        });

        const res = await handler(makeRequest("GET"));

        expect(res).toBe(customResponse); // exact same object — not re-wrapped
        expect(res.status).toBe(200);
        expect(res.headers.get("X-Custom-Header")).toBe("custom-value");
        const body = await res.json();
        expect(body).toEqual({ status: "accepted" });
    });

    it("preserves Set-Cookie header when handler returns a NextResponse", async () => {
        const cookieValue =
            "authjs.session-token=jwt-payload; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000";

        const handler = apiHandler({
            POST: async () => {
                const res = NextResponse.json({ ok: true });
                res.headers.set("Set-Cookie", cookieValue);
                return res;
            },
        });

        const res = await handler(makeRequest("POST"));

        // NextResponse extends Response — the instanceof check must pass it through
        expect(res instanceof Response).toBe(true);
        expect(res.headers.get("Set-Cookie")).toBe(cookieValue);
        const body = await res.json();
        // Body must NOT be re-wrapped in the { err: false } envelope
        expect(body).toEqual({ ok: true });
    });

    it("returns a NextResponse with custom status code unchanged", async () => {
        const handler = apiHandler({
            POST: async () => NextResponse.json({ message: "not found" }, { status: 404 }),
        });

        const res = await handler(makeRequest("POST"));

        expect(res.status).toBe(404);
        const body = await res.json();
        expect(body).toEqual({ message: "not found" });
    });
});

describe("apiHandler — error envelope (regression)", () => {
    it("produces { err: true, message } envelope when the handler throws a plain Error", async () => {
        const handler = apiHandler({
            POST: async () => {
                throw new Error("something went wrong");
            },
        });

        const res = await handler(makeRequest("POST"));

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body).toEqual(
            expect.objectContaining({ err: true, message: expect.any(String) })
        );
    });

    it("uses the UserFacingError message and statusCode for the error envelope", async () => {
        const handler = apiHandler({
            POST: async () => {
                throw new UserFacingError("Email is required", 400);
            },
        });

        const res = await handler(makeRequest("POST"));

        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body).toEqual({ err: true, message: "Email is required" });
    });

    // Regression: the client signs out on 401 + code "session_invalid"; status and code must reach the response.
    it("answers a public HTTP error with its status, message and code", async () => {
        const handler = apiHandler({
            POST: async () => {
                throw Object.assign(new Error("You need to be logged in"), {
                    [PUBLIC_HTTP_ERROR_BRAND]: true,
                    expose: true,
                    statusCode: 401,
                    code: "session_invalid",
                });
            },
        });

        const res = await handler(makeRequest("POST"));

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ err: true, message: "You need to be logged in", code: "session_invalid" });
    });

    // Regression: http-errors-style objects (expose + statusCode) from third-party libs must not leak their message.
    it("does not expose an unbranded error that follows the http-errors expose convention", async () => {
        const handler = apiHandler({
            POST: async () => {
                throw Object.assign(new Error("db password rejected for admin@10.0.0.5"), {
                    expose: true,
                    statusCode: 401,
                    code: "session_invalid",
                });
            },
        });

        const res = await handler(makeRequest("POST"));

        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body).not.toHaveProperty("code");
        expect(body.message).not.toContain("db password");
    });

    it("does not trust statusCode on errors without expose", async () => {
        const handler = apiHandler({
            POST: async () => {
                throw Object.assign(new Error("internal detail"), { statusCode: 401, code: "session_invalid" });
            },
        });

        const res = await handler(makeRequest("POST"));

        expect(res.status).toBe(500);
        expect(await res.json()).not.toHaveProperty("code");
    });

    it("returns 405 for an unsupported method", async () => {
        const handler = apiHandler({
            POST: async () => ({ ok: true }),
        });

        const res = await handler(makeRequest("DELETE"));

        expect(res.status).toBe(405);
        const body = await res.json();
        expect(body).toEqual({ err: true, message: "Method Not Allowed" });
    });
});
