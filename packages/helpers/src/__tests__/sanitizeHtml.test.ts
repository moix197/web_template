import { describe, it, expect } from "vitest";
import {
    sanitizeRichTextHtml,
    sanitizeBookHtml,
    extractTextFromHtml,
    MAX_EXTRACT_HTML_CHARS,
    MAX_EXTRACT_HTML_TAGS,
} from "../sanitizeHtml";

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

    it("keeps line breaks for br and closing block tags written with attributes or odd case", () => {
        expect(extractTextFromHtml('a<BR class="x">b<br/>c<DIV id="d">d</DIV >e')).toBe("a\nb\ncd\ne");
    });

    it("does not turn escaped tag text into line breaks", () => {
        expect(extractTextFromHtml("<p>use &lt;br&gt; and &lt;/p&gt; here</p>")).toBe("use <br> and </p> here");
    });
});

describe("extractTextFromHtml hidden elements", () => {
    it.each([
        ['<p hidden>secret</p>', "hidden attribute"],
        ['<div style="display:none">secret</div>', "display:none"],
        ['<div style="color:red; DISPLAY : None !important">secret</div>', "display:none with case/!important"],
        ['<span style="visibility:hidden">secret</span>', "visibility:hidden"],
        ['<span style="font-size:0px">secret</span>', "font-size:0"],
        ['<span style="opacity:0.0">secret</span>', "opacity:0"],
        ['<table style="display:none"><tr><td><b>secret</b></td></tr></table>', "nested content"],
        ['<img hidden><span hidden>secret</span>', "void hidden element"],
    ])("drops %s (%s)", (hiddenHtml) => {
        const out = extractTextFromHtml(`<p>Hello</p>${hiddenHtml}<p>World</p>`);
        expect(out).toBe("Hello\nWorld");
    });

    it("keeps visible text, aria-hidden and non-zero sizes", () => {
        const html = '<span aria-hidden="true">a</span> <span style="font-size:10px;opacity:0.5">b</span> <span style="display:block">c</span>';
        expect(extractTextFromHtml(html)).toBe("a b c");
    });

    it("keeps MJML/hybrid columns that reset font-size inside a font-size:0 cell", () => {
        const html =
            '<table><tr><td style="font-size:0px"><div style="display:inline-block;font-size:14px">Your order #123 shipped. Call +1 555 867 5309.</div></td></tr></table>';
        expect(extractTextFromHtml(html)).toBe("Your order #123 shipped. Call +1 555 867 5309.");
    });

    it("drops font-size:0 / visibility:hidden text but not descendants that re-enable it", () => {
        const html =
            '<div style="font-size:0">gap<span style="font-size:12pt">A<i style="font-size:0">x</i><b>B</b></span>' +
            '<span style="font-size:2em">rel</span></div>' +
            '<div style="visibility:hidden">h<span style="visibility:visible">C<span>D</span></span><span style="visibility:inherit">i</span></div>';
        expect(extractTextFromHtml(html)).toBe("AB\nCD");
    });

    it("shows a hidden-attribute element whose inline display overrides it", () => {
        expect(extractTextFromHtml('<div hidden style="display:block">shown</div>')).toBe("shown");
        expect(extractTextFromHtml('<div hidden style="display:none">x</div><div hidden style="display:revert">y</div>')).toBe("");
        expect(extractTextFromHtml('<div hidden style="display:bogus!">x</div>')).toBe("");
    });

    it("keeps opacity:0 as a whole-subtree drop", () => {
        expect(extractTextFromHtml('<p>a</p><div style="opacity:0"><span style="opacity:1">x</span></div><p>b</p>')).toBe("a\nb");
        expect(extractTextFromHtml('<span style="opacity:-1">x</span><span style="opacity:0%">y</span>z')).toBe("z");
    });

    it.each([
        ["display:none;display:block", "T"],
        ["display:block;display:none", ""],
        ["display:none !IMPORTANT;display:block", ""],
        ["display:none ! important;display:block", ""],
        ["display:block!important;display:none", "T"],
        ["display:/**/none", ""],
        ["display:/* none */block", "T"],
        ["display:none/* unterminated", ""],
        ["display:none;/* x */display:block", "T"],
        ["font-size:0abc", "T"],
        ["font-size:0;font-size:0abc", ""],
        ["font-size:0", ""],
        ["font-size:0px", ""],
        ["font-size:0em", ""],
        ["font-size:0%", ""],
        ["font-size:.0px", ""],
        ["font-size:0.0PX", ""],
        ["font-size:-1px", "T"],
        ["font-size:12", "T"],
        ["visibility:hidden;visibility:visible", "T"],
        ["visibility:visible;visibility:collapse", ""],
        ["opacity:0abc", "T"],
        [`display:${"n".repeat(100)}one`, "T"],
        // Junk later values are invalid, so they never cancel an earlier hiding one...
        ["display:none;display:x", ""],
        ["display:none;display:none important", ""],
        ["display:none;display:block block", ""],
        ["display:none;display:list-item grid", ""],
        ["display:none;display:var(--d)", ""],
        ["visibility:hidden;visibility:x", ""],
        ["visibility:hidden;visibility:hidden important", ""],
        ["font-size:0;font-size:x", ""],
        ["font-size:0;font-size:12", ""],
        ["opacity:0;opacity:x", ""],
        ["opacity:0;opacity:1px", ""],
        // ...nor hide anything themselves.
        ["display:x", "T"],
        ["visibility:x", "T"],
        ["font-size:x", "T"],
        ["opacity:x", "T"],
        // Valid display values (incl. multi-keyword) still override.
        ["display:none;display:inline flex", "T"],
        ["display:none;display:list-item block flow-root", "T"],
        ["display:none;display:table-row-group", "T"],
        ["display:none;display:ruby-text", "T"],
        // Values we cannot evaluate: inherit (here the visible root) for font-size / visibility; visible for opacity.
        ["font-size:0;font-size:calc(10px + 2px)", "T"],
        ["font-size:0;font-size:var(--s)", "T"],
        ["font-size:0;font-size:1\\34 px", "T"],
        ["opacity:0;opacity:calc(1)", "T"],
        ["visibility:hidden;visibility:var(--v)", "T"],
        // Scientific notation is parsed.
        ["font-size:0e3px", ""],
        ["font-size:0;font-size:1.4e1px", "T"],
        ["opacity:1e-9", "T"],
        ["opacity:0e1", ""],
        // Unsupported display values are ignored; table columns render no content.
        ["display:none;display:run-in", ""],
        ["display:none;display:ruby-base-container", ""],
        ["display:none;display:ruby-text-container", ""],
        ["display:table-column", ""],
        ["display:table-column-group", ""],
        // `;` inside strings, url() / functions and after a backslash does not end a declaration.
        ["display:none;font-family:'a;display:block;b'", ""],
        ["display:none;x:a\\;display:block", ""],
        ["display:none;background:url(a;display:block;b)", ""],
        ["opacity:0;x:'a;opacity:1;b'", ""],
        ['display:none;x:"a;display:block', ""],
        ["display:none;x:f(a;display:block", ""],
        ["x:'a/*';display:none;y:'*/'", ""],
        ["display:none;x:'a';display:block", "T"],
        // CSS escapes are decoded before classification.
        ["display:n\\one", ""],
        ["display:\\6e one", ""],
        ["visibility:\\hidde\\n", ""],
        // `\e` is a hex escape (U+000E), so this is not "hidden": invalid, ignored.
        ["visibility:hidd\\en", "T"],
        ["font-size:\\30 px", ""],
        ["display:none;display:bl\\6f ck", "T"],
        ["display:none;display:\\0", ""],
    ])("resolves style %j like a browser", (style, expected) => {
        expect(extractTextFromHtml(`<span style="${style}">T</span>`)).toBe(expected);
    });

    it("lets values we cannot evaluate inherit the parent's font-size / visibility (opacity: visible)", () => {
        expect(extractTextFromHtml('<td style="font-size:0"><span style="font-size:var(--s)">x</span></td>')).toBe("");
        expect(extractTextFromHtml('<td style="font-size:0"><span style="font:calc(1em + 4px) Arial">x</span></td>')).toBe("");
        expect(extractTextFromHtml('<td style="visibility:hidden"><span style="visibility:var(--v)">x</span></td>')).toBe("");
        expect(extractTextFromHtml('<td style="font-size:0"><span style="font-size:calc(14px)">x</span></td>')).toBe("");
        expect(extractTextFromHtml('<span style="opacity:0;opacity:var(--o)">T</span>')).toBe("T");
    });

    it("does not let a junk display value override the hidden attribute", () => {
        expect(extractTextFromHtml('<div hidden style="display:bogus">LEAK</div>')).toBe("");
        expect(extractTextFromHtml('<div hidden style="display:var(--x)">LEAK</div>')).toBe("");
        expect(extractTextFromHtml('<span style="display:none;display:x">LEAK</span>')).toBe("");
    });

    it.each([
        ['<div style="font:14px Arial">VIS</div>', "font shorthand"],
        ['<div style="font:italic bold 14px/1.5 Arial, sans-serif">VIS</div>', "font shorthand with style, weight and line-height"],
        ['<div style="font:caption">VIS</div>', "system font"],
        ['<font size="2">VIS</font>', "<font size>"],
        ['<font size="+1">VIS</font>', "<font size=+n>"],
    ])("re-enables text under a font-size:0 cell via %s (%s)", (inner) => {
        expect(extractTextFromHtml(`<table><tr><td style="font-size:0">gap${inner}</td></tr></table>`)).toBe("VIS");
    });

    it("drops text whose font shorthand size is 0 and lets inline font-size beat <font size>", () => {
        expect(extractTextFromHtml('<p>a</p><span style="font:0px Arial">x</span><span style="font:bold 0/1 serif">y</span>')).toBe("a");
        expect(extractTextFromHtml('<font size="3" style="font-size:0">x</font>z')).toBe("z");
        expect(extractTextFromHtml('<td style="font-size:0"><span style="font:14px a;font-size:0">x</span></td>')).toBe("");
        expect(extractTextFromHtml('<td style="font-size:0"><font size="abc">x</font></td>')).toBe("");
    });
});

describe("extractTextFromHtml adversarial input (ReDoS / parser blow-up)", () => {
    // Before the fix `"<br ".repeat(200_000)` took ~39s and 300KB of `<div>` ~0.5s.
    const BOUND_MS = 500;
    const N = 1_000_000;
    const fill = (unit: string) => unit.repeat(Math.ceil(N / unit.length)).slice(0, N);

    it.each([
        ["unclosed <br", "<br ".repeat(200_000)],
        ["unclosed tags", fill("<p ")],
        ["deeply nested open tags", fill("<div>")],
        ["nested then unmatched closes", "<span>".repeat(100_000) + "x" + "</b>".repeat(100_000)],
        ["huge attribute value", `<p title="${"a".repeat(N)}">x</p>`],
        ["huge inline style", `<p style="${"color:red;".repeat(N / 10)}">x</p>`],
        ["many entities", fill("&amp;&#x41;&lt;")],
        ["many hidden elements", fill('<p hidden>x</p>y')],
        [
            "10k nested elements alternating font-size 0 / 14px",
            '<span style="font-size:0">a<span style="font-size:14px">b'.repeat(MAX_EXTRACT_HTML_TAGS / 2) + "x",
        ],
        ["style with many quotes, parens and escapes", `<p style="${"x:'a;(b\\;c';y:url(d;e);z:\\31 0px;".repeat(8000)}">x</p>y`],
        ["unterminated paren in style", `<p style="display:none;x:${"(".repeat(250_000)}">x</p>y`],
        ["many styled siblings", fill('<span style="font-size:0;visibility:hidden;/*c*/display:block!important">t</span>')],
        ["huge comment-laden style (within the char cap)", `<p style="${"/*a*/display:/**/none;font-size:0;".repeat(7000)}">x</p>y`],
        ["bare < run", fill("<")],
        ["unterminated comments", fill("<!--")],
    ])("%s completes fast with bounded output", (_name, html) => {
        const started = performance.now();
        const out = extractTextFromHtml(html);
        expect(performance.now() - started).toBeLessThan(BOUND_MS);
        expect(out.length).toBeLessThanOrEqual(MAX_EXTRACT_HTML_CHARS);
    });

    it("ignores input past the character cap", () => {
        const html = `<p>${"a".repeat(MAX_EXTRACT_HTML_CHARS)}</p><p>TAIL</p>`;
        expect(extractTextFromHtml(html)).not.toContain("TAIL");
    });

    it("ignores input past the tag cap", () => {
        const html = `${"<b>x</b>".repeat(MAX_EXTRACT_HTML_TAGS)}<p>TAIL</p>`;
        const out = extractTextFromHtml(html);
        expect(out).not.toContain("TAIL");
        expect(out.startsWith("xxx")).toBe(true);
    });
});
