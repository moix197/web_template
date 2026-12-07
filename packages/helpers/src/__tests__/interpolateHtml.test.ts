import { describe, it, expect } from "vitest";
import { escapeHtml, escapeHtmlUrl } from "../escapeHtml";
import { interpolateHtml } from "../interpolateHtml";
import { interpolateString } from "../utils";

describe("escapeHtml", () => {
    it("escapes the five HTML-significant characters", () => {
        expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
            "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
        );
    });

    it("returns empty string for null/undefined and stringifies others", () => {
        expect(escapeHtml(undefined)).toBe("");
        expect(escapeHtml(null)).toBe("");
        expect(escapeHtml(42)).toBe("42");
    });
});

describe("escapeHtmlUrl", () => {
    it("keeps http(s), mailto and root-relative URLs (escaped)", () => {
        expect(escapeHtmlUrl("https://a.com/?x=1&y=2")).toBe("https://a.com/?x=1&amp;y=2");
        expect(escapeHtmlUrl("mailto:a@b.com")).toBe("mailto:a@b.com");
        expect(escapeHtmlUrl("/dashboard")).toBe("/dashboard");
    });

    it("replaces javascript:, data: and protocol-relative URLs with the fallback", () => {
        expect(escapeHtmlUrl("javascript:alert(1)")).toBe("#");
        expect(escapeHtmlUrl(" data:text/html,<b>")).toBe("#");
        expect(escapeHtmlUrl("//evil.com")).toBe("#");
        expect(escapeHtmlUrl(undefined)).toBe("#");
    });
});

describe("interpolateHtml", () => {
    it("escapes interpolated values (regression: interpolateString does not)", () => {
        const data = { name: `<img src=x onerror="alert(1)">` };
        expect(interpolateString("<p>{name}</p>", data)).toContain("<img");
        const html = interpolateHtml("<p>Hi {name}</p>", data);
        expect(html).toBe("<p>Hi &lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>");
        expect(html).not.toContain("<img");
    });

    it("resolves nested paths and leaves unresolved placeholders untouched", () => {
        expect(interpolateHtml("{a.b} {missing}", { a: { b: "x&y" } })).toBe("x&amp;y {missing}");
    });

    it("keeps the template's own HTML intact", () => {
        expect(interpolateHtml(`<a href="/t/{slug}">Go</a>`, { slug: "s" })).toBe(`<a href="/t/s">Go</a>`);
    });

    it("{html:path} inserts sanitized rich text", () => {
        const data = { body: `<strong>ok</strong><script>alert(1)</script><img src="x" onerror="y">` };
        const html = interpolateHtml("<div>{html:body}</div>", data);
        expect(html).toContain("<strong>ok</strong>");
        expect(html).not.toContain("<script");
        expect(html).not.toContain("onerror");
    });

    it("returns empty string for an empty template", () => {
        expect(interpolateHtml("", { a: 1 })).toBe("");
    });
});
