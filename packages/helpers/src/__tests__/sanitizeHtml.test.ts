import { describe, it, expect } from "vitest";
import { sanitizeRichTextHtml } from "../sanitizeHtml";

describe("sanitizeRichTextHtml", () => {
    it("strips event handlers such as <img onerror>", () => {
        const out = sanitizeRichTextHtml('<p>hi</p><img src=x onerror="alert(1)">');
        expect(out).not.toMatch(/onerror/i);
        expect(out).toContain("<p>hi</p>");
    });

    it("strips the slash-separated handler that bypassed the old blocklist", () => {
        expect(sanitizeRichTextHtml('<img src="x"/onerror=alert(1)>')).not.toMatch(/onerror/i);
    });

    it("removes javascript: links", () => {
        const out = sanitizeRichTextHtml('<a href="javascript:alert(1)">x</a>');
        expect(out).not.toMatch(/javascript:/i);
    });

    it("removes data: and protocol-relative image sources", () => {
        expect(sanitizeRichTextHtml('<img src="data:image/svg+xml,<svg onload=alert(1)>">')).not.toContain("data:");
        expect(sanitizeRichTextHtml('<img src="//evil.example/x.png">')).not.toContain("evil.example");
    });

    it("drops script, iframe and style entirely", () => {
        const out = sanitizeRichTextHtml('<script>alert(1)</script><iframe src="x"></iframe><style>*{}</style><p>ok</p>');
        expect(out).toBe("<p>ok</p>");
    });

    it("keeps TipTap formatting and mention spans", () => {
        const html =
            '<p><strong>Bold</strong> <em>it</em> <span class="mention" data-type="mention" data-id="u1" data-label="Ana">@Ana</span></p><ul><li>a</li></ul>';
        expect(sanitizeRichTextHtml(html)).toBe(html);
    });

    it("keeps https links and forces rel on target=_blank", () => {
        const out = sanitizeRichTextHtml('<a href="https://example.com" target="_blank">x</a>');
        expect(out).toContain('href="https://example.com"');
        expect(out).toContain('rel="noopener noreferrer nofollow"');
    });

    it("returns empty string for non-strings", () => {
        expect(sanitizeRichTextHtml({ $gt: "" })).toBe("");
        expect(sanitizeRichTextHtml(undefined)).toBe("");
    });
});
