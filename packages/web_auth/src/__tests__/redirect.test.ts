import { describe, it, expect } from "vitest";
import { resolveAuthRedirect } from "../server/redirect";

const BASE = "https://app.example.com";

describe("resolveAuthRedirect", () => {
    it("keeps same-origin relative and absolute URLs", () => {
        expect(resolveAuthRedirect("/dashboard/acme", BASE)).toBe(`${BASE}/dashboard/acme`);
        expect(resolveAuthRedirect(`${BASE}/settings`, BASE)).toBe(`${BASE}/settings`);
    });

    it.each(["https://evil.com/x", "//evil.com", "/\\evil.com", "javascript:alert(1)", "nonsense"])(
        "sends %j to the dashboard",
        (url) => {
            expect(resolveAuthRedirect(url, BASE)).toBe(`${BASE}/dashboard`);
        },
    );
});
