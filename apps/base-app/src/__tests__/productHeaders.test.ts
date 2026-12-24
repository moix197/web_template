import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config.mjs";
import { mergeHeaders } from "../../productHeaders.mjs";

const core = [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
];

describe("mergeHeaders", () => {
    it("leaves core's headers as they are when the product has none", () => {
        expect(mergeHeaders(core, [])).toEqual(core);
    });

    it("adds a new header after core's", () => {
        const added = { key: "X-Robots-Tag", value: "noindex" };
        expect(mergeHeaders(core, [added])).toEqual([...core, added]);
    });

    it("keeps core's policy and adds the product's as a second one", () => {
        expect(mergeHeaders(core, [{ key: "content-security-policy", value: "frame-ancestors *; object-src 'none'" }])).toEqual([
            core[0],
            { key: "Content-Security-Policy", value: "frame-ancestors 'none', frame-ancestors *; object-src 'none'" },
        ]);
    });

    it.each(["X-Frame-Options", "x-frame-options", "Strict-Transport-Security", "Permissions-Policy", "Referrer-Policy", "X-Content-Type-Options",
        "Content-Security-Policy-Report-Only", "Access-Control-Allow-Origin", "Set-Cookie", "Cache-Control"])("refuses %s", (key) => {
        expect(() => mergeHeaders(core, [{ key, value: "x" }])).toThrow(`"${key}" cannot be set by the product`);
    });

    it("refuses an empty value, a line break and a repeated name", () => {
        expect(() => mergeHeaders(core, [{ key: "NEL", value: " " }])).toThrow("needs a value on one line");
        expect(() => mergeHeaders(core, [{ key: "NEL", value: "a\r\nSet-Cookie: b" }])).toThrow("needs a value on one line");
        expect(() => mergeHeaders(core, [{ key: "NEL", value: "a" }, { key: "nel", value: "b" }])).toThrow("listed twice");
    });
});

it("every page gets core's security headers", async () => {
    const rules = await nextConfig.headers();
    expect(rules.map((rule) => rule.source)).toEqual(["/:path*"]);
    const byKey = new Map(rules[0]?.headers.map(({ key, value }) => [key, value]));
    expect(byKey.get("X-Frame-Options")).toBe("DENY");
    expect(byKey.get("X-Content-Type-Options")).toBe("nosniff");
    expect(byKey.get("Content-Security-Policy")).toMatch(/^frame-ancestors 'none'(,|$)/);
    expect([...byKey.keys()]).toEqual(expect.arrayContaining(["Referrer-Policy", "Permissions-Policy", "Content-Security-Policy-Report-Only"]));
});
