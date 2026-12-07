import { describe, it, expect } from "vitest";
import { sanitizeRichTextHtml, sanitizeBookHtml, extractTextFromHtml } from "../sanitizeHtml";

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

describe("comments stay strict", () => {
    it("drops style and iframes in the rich-text profile", () => {
        const out = sanitizeRichTextHtml(
            '<p style="color:red">x</p><iframe src="https://www.youtube.com/embed/abc"></iframe>',
        );
        expect(out).toBe("<p>x</p>");
    });
});

describe("sanitizeBookHtml", () => {
    it("keeps allow-listed inline styles", () => {
        const out = sanitizeBookHtml('<p style="color:#ff0000;text-align:center;font-weight:bold">x</p>');
        expect(out).toContain("color:#ff0000");
        expect(out).toContain("text-align:center");
        expect(out).toContain("font-weight:bold");
    });

    it("drops dangerous or unlisted styles", () => {
        const out = sanitizeBookHtml(
            '<p style="background-image:url(javascript:alert(1));position:fixed;color:expression(alert(1))">x</p>',
        );
        expect(out).not.toMatch(/javascript|position|expression/i);
    });

    it("keeps https YouTube/Vimeo embeds only", () => {
        expect(sanitizeBookHtml('<iframe src="https://www.youtube-nocookie.com/embed/abc"></iframe>')).toContain(
            "youtube-nocookie.com/embed/abc",
        );
        expect(sanitizeBookHtml('<iframe src="https://player.vimeo.com/video/1"></iframe>')).toContain("player.vimeo.com");
        expect(sanitizeBookHtml('<iframe src="https://evil.example/x"></iframe>')).not.toContain("evil.example");
        expect(sanitizeBookHtml('<iframe src="http://www.youtube.com/embed/abc"></iframe>')).not.toContain("http://");
        expect(sanitizeBookHtml('<iframe src="javascript:alert(1)"></iframe>')).not.toMatch(/javascript/i);
    });

    it("still strips handlers and scripts", () => {
        const out = sanitizeBookHtml('<img src="x" onerror="alert(1)"><script>alert(1)</script>');
        expect(out).not.toMatch(/onerror|script/i);
    });
});

describe("extractTextFromHtml", () => {
    it("returns plain text with no tags, keeping block breaks", () => {
        const out = extractTextFromHtml("<div><p>Hi <b>there</b>,</p><p>Call me at 555-867-5309.</p></div>");
        expect(out).toBe("Hi there,\nCall me at 555-867-5309.");
        expect(out).not.toMatch(/[<>]/);
    });

    it("drops script and style contents", () => {
        const out = extractTextFromHtml("<style>p{color:red}</style><script>alert(1)</script><p>Body</p>");
        expect(out).toBe("Body");
    });

    it("decodes entities to plain characters", () => {
        expect(extractTextFromHtml("<p>Tom &amp; Jerry &lt;tj@example.com&gt; &quot;hi&quot;</p>")).toBe(
            'Tom & Jerry <tj@example.com> "hi"',
        );
    });

    it("collapses whitespace and blank lines", () => {
        expect(extractTextFromHtml("<p>a   b</p><br><br><br><p>c</p>")).toBe("a b\n\nc");
    });

    it("returns an empty string for non-strings", () => {
        expect(extractTextFromHtml(null)).toBe("");
        expect(extractTextFromHtml(undefined)).toBe("");
    });
});
