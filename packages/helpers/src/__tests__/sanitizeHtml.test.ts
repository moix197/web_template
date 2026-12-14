import { describe, it, expect } from "vitest";
import {
    sanitizeRichTextHtml,
    sanitizeBookHtml,
    extractTextFromHtml,
    MAX_EXTRACT_HTML_CHARS,
    MAX_EXTRACT_HTML_TAGS,
    MAX_PARSED_STYLE_CHARS,
    parseVisibilityStyle,
    resolveVisibilityDeclarations,
    unparseableStyle,
} from "../sanitizeHtml";
import type { StyleDeclaration, VisibilityStyle } from "../sanitizeHtml";

const nowMs = () => performance.now();

/**
 * Asserts roughly linear scaling instead of a tight wall-clock bound: times `work(size)` against `work(4 * size)`
 * (best of several batches, after a warm-up) and requires the 4x batch to cost well under the 16x a quadratic
 * algorithm would. Load slows both runs alike, so the ratio stays stable where an absolute bound does not.
 * The batch repeats `work` until the small run takes at least MIN_BATCH_MS, so timer noise never dominates the ratio.
 */
const MIN_BATCH_MS = 20;
const MAX_REPS = 2048;
function expectLinearScaling(work: (size: number) => void, size: number) {
    const batch = (n: number, reps: number) => {
        const started = nowMs();
        for (let i = 0; i < reps; i++) work(n);
        return nowMs() - started;
    };
    const best = (n: number, reps: number) => Math.min(...Array.from({ length: 5 }, () => batch(n, reps)));
    work(size);
    let reps = 1;
    while (reps < MAX_REPS && batch(size, reps) < MIN_BATCH_MS) reps *= 2;
    expect(best(size * 4, reps) / best(size, reps)).toBeLessThan(10);
}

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

    it("keeps data-email on mention spans", () => {
        const html =
            '<p><span class="mention" data-type="mention" data-id="u1" data-label="Ana" data-email="ana@example.com">@Ana</span></p>';
        expect(sanitizeRichTextHtml(html)).toBe(html);
    });

    it("strips data-email outside mention spans", () => {
        expect(sanitizeRichTextHtml('<span data-email="a@example.com">x</span>')).toBe("<span>x</span>");
        expect(sanitizeRichTextHtml('<span data-type="other" data-email="a@example.com">x</span>')).toBe(
            '<span data-type="other">x</span>',
        );
        expect(sanitizeRichTextHtml('<p data-email="a@example.com">x</p>')).toBe("<p>x</p>");
        expect(sanitizeRichTextHtml('<a href="https://x.example" data-email="a@example.com">x</a>')).not.toContain(
            "data-email",
        );
    });

    it("drops a mention data-email that is not a plain email address", () => {
        const payloads = [
            '"><script>alert(1)</script>',
            "<img src=x onerror=alert(1)>@x.com",
            "javascript:alert(1)",
            "a b@example.com",
            `${"a".repeat(250)}@example.com`,
        ];
        for (const payload of payloads) {
            const escaped = payload.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
            const out = sanitizeRichTextHtml(
                `<span data-type="mention" data-id="u1" data-email="${escaped}">@x</span>`,
            );
            expect(out).toBe('<span data-type="mention" data-id="u1">@x</span>');
        }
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

    const NBSP = " ";
    /** The style attribute holds `style` exactly (HTML-escaped into a double-quoted attribute). */
    const styled = (style: string, text = "T", tag = "span") =>
        `<${tag} style="${style.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}">${text}</${tag}>`;
    const underZeroFontCell = (inner: string) => `<table><tr><td style="font-size:0">gap${inner}</td></tr></table>`;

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
        ["visibility:hidden;visibility:calc(1)", ""],
        ["font-size:0;font-size:x", ""],
        ["font-size:0;font-size:12", ""],
        ["font-size:0;font-size:foo(1px)", ""],
        ["opacity:0;opacity:x", ""],
        ["opacity:0;opacity:1px", ""],
        // ...nor hide anything themselves.
        ["display:x", "T"],
        ["visibility:x", "T"],
        ["font-size:x", "T"],
        ["opacity:x", "T"],
        // Valid display values (incl. multi-keyword) still override.
        ["display:none;display:inline flex", "T"],
        ["display:none;display:inline\n\tflex", "T"],
        ["display:none;display:list-item block flow-root", "T"],
        ["display:none;display:table-row-group", "T"],
        ["display:none;display:ruby-text", "T"],
        // Functions: substitution inherits (here the visible root), math counts as non-zero, opacity visible.
        ["font-size:0;font-size:calc(10px + 2px)", "T"],
        ["font-size:0;font-size:var(--s)", "T"],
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
        // `;` inside strings, url(), brackets and after a backslash does not end a declaration.
        ["display:none;font-family:'a;display:block;b'", ""],
        ["display:none;x:a\\;display:block", ""],
        ["display:none;background:url(a;display:block;b)", ""],
        ["opacity:0;x:'a;opacity:1;b'", ""],
        ['display:none;x:"a;display:block', ""],
        ["display:none;x:f(a;display:block", ""],
        ["x:'a/*';display:none;y:'*/'", ""],
        ["display:none;x:'a';display:block", "T"],
        ["display:none;x:[a;display:block;]", ""],
        ["display:none;x:{a;display:block}", ""],
        // Quotes do not run past a newline / into an unquoted url().
        ["x:'a\n;display:none", ""],
        ["background:url(a'b);display:none", ""],
        ["url(a/*);display:none", ""],
        // NBSP is not CSS whitespace: `block<NBSP>` is an invalid keyword.
        [`display:none;display:block${NBSP}`, ""],
        [`display:none;display:${NBSP}block`, ""],
        // Backslashes in tracked properties are never decoded: the element is hidden.
        ["display:n\\one", ""],
        ["display:\\6e one", ""],
        ["visibility:\\hidde\\n", ""],
        ["visibility:hidd\\en", ""],
        ["font-size:\\30 px", ""],
        ["display:none;display:bl\\6f ck", ""],
        [`display:none;display:bl\\6f${NBSP}ck`, ""],
        ["display:none;display:bl\\\nock", ""],
        ["display:none;display:inline\\ flex", ""],
        ["display:none!important;display:block\\!important", ""],
        ["font-size:0;font-size:\\31 4px", ""],
        ["opacity:0;opacity:\\31", ""],
        ["d\\isplay:none", ""],
        ["display:none;display:\\0", ""],
        // ...but a backslash in an untracked property or a quoted font family is fine.
        ["background:url(a\\)b);color:red", "T"],
        ['font:14px "A\\"B"', "T"],
        // Parse-error fallback: a hiding piece => hidden; non-hiding pieces are ignored.
        ["background:url(x;color:red", "T"],
        ["color:'red", "T"],
        ["color:'red;opacity:1", "T"],
        ["display:none;background:url(a/*);display:block", "T"],
        ["x:'a;opacity:1", "T"],
        ["display:none;}", ""],
        ["x:'a;display:none", ""],
        ["x:'a;visibility:hidden", ""],
        ["x:'a;font-size:0 !important", ""],
        ["x:'a;opacity:0", ""],
        ["x:'a;display:/**/none", ""],
        ["x:'a;display:none;display:block", ""],
        ["*display:none", "T"],
        ["_display:none", "T"],
        ["display:none;*display:block", ""],
        ["display:none;_display:block", ""],
        ["display:block;*display:none", "T"],
        // A `/*` inside a string or url() defeats naive comment stripping: any hint word hides.
        ['x:"/*";display:none/**/;}', ""],
        ['x:"/*";display/**/:none;}', ""],
        ['x:"/*";display:/**/none;}', ""],
        ["x:url(/*);display:none/**/;}", ""],
        ['x:"/*";display:/*;*/none;}', ""],
        ["x:'/*';opacity:0/**/;}", ""],
        ["url(a/*);visibility:hidden", ""],
        ["x:'a;color:red\\", ""],
        // postcss leniencies a browser does not share take the fallback too.
        ["display:none;:display:block", ""],
        ["display:none;::display:block", ""],
        ["display:none;display !:block", ""],
        [":color:red", "T"],
        ["display:none;;display:block", "T"],
        ["display/**/:/**/none", ""],
    ])("resolves style %j like a browser", (style, expected) => {
        expect(extractTextFromHtml(styled(style))).toBe(expected);
    });

    it("lets var() inherit the parent's font-size / visibility; math functions count as non-zero", () => {
        expect(extractTextFromHtml(underZeroFontCell(styled("font-size:var(--s)", "x")))).toBe("");
        expect(extractTextFromHtml(underZeroFontCell(styled("font:var(--f) Arial", "x")))).toBe("");
        expect(extractTextFromHtml(`<td style="visibility:hidden">${styled("visibility:var(--v)", "x")}</td>`)).toBe("");
        expect(extractTextFromHtml(underZeroFontCell(styled("font-size:clamp(14px,2vw,16px)", "VIS")))).toBe("VIS");
        expect(extractTextFromHtml(underZeroFontCell(styled("font-size:max(12px, 1em)", "VIS")))).toBe("VIS");
        expect(extractTextFromHtml(underZeroFontCell(styled("font:bold calc(1em + 4px) Arial", "VIS")))).toBe("VIS");
        expect(extractTextFromHtml(styled("opacity:0;opacity:var(--o)"))).toBe("T");
    });

    it.each([
        "color:#000 font-size:14px",
        "font-size:14px;color:red;}",
        "font-family:'Arial,sans-serif",
        "background:url('a.png)",
        "url('a.png)",
        "width:calc(100% - 20px",
        "calc(100% - 20px",
        "color:red;/* unclosed comment",
        "color:{{color}}",
        "font-size:14px;color",
        ";:red",
        "x:a:b",
        "display:inline-block;*display:inline;zoom:1;font-size:14px",
        "_height:1px;font-size:14px",
        "font-family:O'Brien;\n color:#000;\n font-size:14px",
    ])("keeps text under the sloppy but legit style %j", (style) => {
        expect(extractTextFromHtml(styled(style, "VIS", "div"))).toBe("VIS");
    });

    it.each([
        'x:"/*";display:none/**/;}',
        "x:url(/*);display:none/**/;}",
        'x:"/*";display:/*;*/none;}',
    ])("hides the comment-in-string leak %j past the postcss cap too", (leak) => {
        const style = `${leak}${";color:red".repeat(Math.ceil(MAX_PARSED_STYLE_CHARS / 10))}`;
        expect(style.length).toBeGreaterThan(MAX_PARSED_STYLE_CHARS);
        expect(extractTextFromHtml(styled(style))).toBe("");
    });

    it("known gap: a rejected style with a comment and a hint word is hidden even when legit", () => {
        expect(extractTextFromHtml(styled("color:#000 font-size:14px/* c */", "VIS"))).toBe("");
    });

    it("skips IE-hack declarations so MJML/hybrid columns under a font-size:0 cell stay visible", () => {
        expect(extractTextFromHtml('<td style="font-size:0"><div style="display:inline-block;*display:inline;zoom:1;font-size:14px">Col</div></td>')).toBe("Col");
        expect(extractTextFromHtml('<td style="font-size:0"><div style="_height:1px;font-size:14px">Col</div></td>')).toBe("Col");
    });

    it("known limitation: a rejected style re-enables nothing, so under a font-size:0 parent its text stays hidden", () => {
        // Browsers end the bad string at the newline and apply font-size:14px; postcss throws "Unclosed string".
        const style = "font-family:O'Brien;\n color:#000;\n font-size:14px";
        expect(extractTextFromHtml(underZeroFontCell(styled(style, "VIS", "div")))).toBe("");
    });

    it("parse-error fallback stays linear on attacker-sized styles", () => {
        expectLinearScaling((k) => {
            const pieces = "display:x;font:a b c;".repeat(k);
            expect(unparseableStyle(pieces)).toEqual({});
            expect(unparseableStyle(`${pieces}/*`)).toEqual({ forceHidden: true });
            expect(unparseableStyle("color:red;/*".repeat(k * 2))).toEqual({});
            expect(unparseableStyle(`${"x:'a;".repeat(k * 4)}display:none`)).toEqual({ forceHidden: true });
        }, 4_000);
    });

    it("never decodes a sourceMappingURL annotation in a style (postcss map:false)", () => {
        const map = btoa(JSON.stringify({ version: 3, sources: ["x"], mappings: "AAAA" }));
        const annotation = `/*# sourceMappingURL=data:application/json;base64,${map} */`;
        expect(extractTextFromHtml(styled(`${annotation}display:none`))).toBe("");
        expect(extractTextFromHtml(styled(`display:block;${annotation}`))).toBe("T");
        expect(extractTextFromHtml(styled("/*# sourceMappingURL=data:application/json;base64,!!notjson */color:red"))).toBe("T");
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

    it.each([
        "font:italic 700 13px/1.4 'Helvetica Neue'",
        "font:14px Arial",
        "font:normal 14px/20px Arial",
        "font:bold small-caps 14px / 20px Georgia, serif",
        "font:14px/ 20px Arial",
        "font:status-bar",
        "font:12px/1.5 Arial,sans-serif",
        "font:bold 12px Arial",
        "font:italic small-caps bold condensed 16px/2 cursive",
        'font:normal normal 400 14px/normal "Open Sans",sans-serif',
        'font:14px/20px -apple-system,BlinkMacSystemFont,"Segoe UI"',
        "font:medium serif",
        "font:caption",
        "font:14px _custom",
        "font:14px a b c,serif",
        "font:14px 'Helvetica Neue', Helvetica, Arial, sans-serif",
        'font:14px "a,b", serif',
        "font:14px \"it's\"",
        "font:14px Ünïcode Sans",
    ])("re-enables text under a font-size:0 cell via the valid shorthand %j", (style) => {
        expect(extractTextFromHtml(underZeroFontCell(styled(style, "VIS")))).toBe("VIS");
    });

    it.each([
        "font:'x 14px y'",
        "font:14px",
        "font:14px/",
        "font:Arial 14px",
        "font:14px Arial bold",
        "font:700 Arial",
        "font:inherit Arial",
        "font:14px/ ",
        "font:a b c d e 14px Arial",
        "font:bold bold 14px a",
        "font:italic oblique 14px a",
        "font:400 bold 14px a",
        "font:condensed expanded 14px a",
        "font:small-caps small-caps 14px a",
        "font:normal normal normal normal normal 14px a",
        "font:14px/foo serif",
        "font:14px/1.5/2 a",
        "font:14px/-1 a",
        "font:14px/ /2 a",
        "font:14px 1px",
        "font:14px 0",
        "font:14px ,",
        "font:14px -1x",
        "font:14px a,1px",
        'font:14px a, "b", 0',
        "font:14px a,,b",
        "font:14px a,",
        "font:14px a , ,",
        "font:14px a,-1x",
        "font:14px a,#x",
        'font:14px "a" b',
        "font:14px a,inherit",
        "font:14px a, default",
        "font:14px initial",
        'font:14px serif "x"',
        'font:14px "a"b',
        "font:14px a.b",
    ])("ignores the invalid font shorthand %j (text under a font-size:0 cell stays hidden)", (style) => {
        expect(extractTextFromHtml(underZeroFontCell(styled(style, "x")))).toBe("");
        expect(extractTextFromHtml(styled(`font-size:0;${style}`, "x"))).toBe("");
    });

    it.each([
        "font:0 a,1px",
        "font:0 a,,b",
        'font:0 "a" b',
        "font:0 a, default",
        "font:0px/foo serif",
        "font:0",
    ])("does not hide on the invalid zero-size font shorthand %j (browsers ignore it)", (style) => {
        expect(extractTextFromHtml(styled(style, "VIS"))).toBe("VIS");
    });

    it("still hides a zero-size font shorthand whose families hold a style/weight keyword (valid CSS)", () => {
        expect(extractTextFromHtml(styled("font:0 Arial bold", "x"))).toBe("");
        expect(extractTextFromHtml(underZeroFontCell(styled("font:14px Arial bold", "x")))).toBe("");
    });

    describe("font shorthand over the length cap", () => {
        const longFamilies = Array.from({ length: 40 }, (_, index) => `Family${index}`).join(", ");

        it("hides text when the size before the long family list is zero", () => {
            expect(extractTextFromHtml(styled(`font:0 ${"a".repeat(300)}`, "X", "div"))).toBe("");
            expect(extractTextFromHtml(styled(`font:bold 0px/1 ${longFamilies}`, "X", "div"))).toBe("");
        });

        it("never re-enables from an unvalidated long value: it inherits", () => {
            expect(extractTextFromHtml(styled(`font:14px ${longFamilies}`, "VIS", "div"))).toBe("VIS");
            // Documented gap: browsers would show this text.
            expect(extractTextFromHtml(underZeroFontCell(styled(`font:14px ${longFamilies}`, "x", "div")))).toBe("");
        });
    });

    it("drops text whose font shorthand size is 0 and lets inline font-size beat <font size>", () => {
        expect(extractTextFromHtml('<p>a</p><span style="font:0px Arial">x</span><span style="font:bold 0/1 serif">y</span>')).toBe("a");
        expect(extractTextFromHtml('<font size="3" style="font-size:0">x</font>z')).toBe("z");
        expect(extractTextFromHtml('<td style="font-size:0"><span style="font:14px a;font-size:0">x</span></td>')).toBe("");
        expect(extractTextFromHtml('<td style="font-size:0"><font size="abc">x</font></td>')).toBe("");
    });
});

describe("parseVisibilityStyle differential fuzz", () => {
    /** Deterministic PRNG (mulberry32). */
    function makeRandom(seed: number): () => number {
        let state = seed;
        return () => {
            state = (state + 0x6d2b79f5) | 0;
            let t = Math.imul(state ^ (state >>> 15), 1 | state);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    const TOKENS = [
        ";", ":", "'", '"', "(", ")", "\\", "/", "*", "[", "]", "{", "}", "!", "\n", " ", " ",
        "display", "none", "block", "inline flex", "visibility", "hidden", "visible", "font-size", "font", "0", "14px",
        "opacity", "1", "important", "color", "red", "var(--x)", "calc(1px)",
    ];
    /** Characters that make CSS tokenization differ from a plain split on `;`. */
    const SPECIAL = /[\\'"()[\]{}/*]/;

    const trimCss = (text: string) => text.replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, "");

    /**
     * Reference for plain styles: split on `;`, `prop:value`, trailing
     * `!important`. A declaration that is not `name:value` with a non-empty
     * single-word name and no second `:` is a parse error (the
     * unparseableStyle fallback; browsers would ignore just that declaration).
     */
    function referenceStyle(style: string): VisibilityStyle {
        const declarations: StyleDeclaration[] = [];
        for (const piece of style.split(";")) {
            if (trimCss(piece) === "") continue;
            const colon = piece.indexOf(":");
            if (colon === -1) return unparseableStyle(style);
            const prop = trimCss(piece.slice(0, colon));
            const raw = piece.slice(colon + 1);
            if (prop === "" || /[ \t\n\r\f]/.test(prop) || raw.includes(":")) return unparseableStyle(style);
            const important = /!\s*important\s*$/i.exec(raw);
            declarations.push({ prop, value: trimCss(important ? raw.slice(0, important.index) : raw), important: important !== null });
        }
        return resolveVisibilityDeclarations(declarations);
    }

    it("never throws and matches the plain split on styles without special characters", () => {
        const random = makeRandom(1234);
        const mismatches: string[] = [];
        let compared = 0;
        const started = performance.now();
        for (let i = 0; i < 6000; i++) {
            const length = 1 + Math.floor(random() * 14);
            let style = "";
            for (let t = 0; t < length; t++) style += TOKENS[Math.floor(random() * TOKENS.length)];
            const actual = parseVisibilityStyle(style);
            if (SPECIAL.test(style)) continue;
            compared++;
            if (JSON.stringify(actual) !== JSON.stringify(referenceStyle(style))) mismatches.push(style);
        }
        expect(performance.now() - started).toBeLessThan(5000);
        expect(mismatches).toEqual([]);
        expect(compared).toBeGreaterThan(500);
    });
});

describe("extractTextFromHtml adversarial input (ReDoS / parser blow-up)", () => {
    // Before the fix `"<br ".repeat(200_000)` took ~39s and 300KB of `<div>` ~0.5s.
    // Each case builds its input from a character budget. Linearity is measured below the input cap
    // (MAX_EXTRACT_HTML_CHARS) so the cap cannot mask a superlinear parse; the full-size run proves bounded output.
    const N = 1_000_000;
    const SCALE = 40_000;
    // Loose absolute ceiling for the full-size run: catches per-unit quadratic cost the 4x ratio cannot (e.g. per-style), survives load.
    const FULL_SIZE_CEILING_MS = 5000;
    const fill = (unit: string, size: number) => unit.repeat(Math.max(1, Math.ceil(size / unit.length))).slice(0, size);
    const capStyle = (unit: string) => unit.repeat(Math.floor((MAX_PARSED_STYLE_CHARS - 1) / unit.length));
    const cases: Array<[string, (size: number) => string]> = [
        ["unclosed <br", (n) => fill("<br ", n)],
        ["unclosed tags", (n) => fill("<p ", n)],
        ["deeply nested open tags", (n) => fill("<div>", n)],
        ["nested then unmatched closes", (n) => "<span>".repeat(n / 10) + "x" + "</b>".repeat(n / 10)],
        ["huge attribute value", (n) => `<p title="${"a".repeat(n)}">x</p>`],
        ["huge inline style", (n) => `<p style="${fill("color:red;", n)}">x</p>`],
        ["many entities", (n) => fill("&amp;&#x41;&lt;", n)],
        ["many hidden elements", (n) => fill("<p hidden>x</p>y", n)],
        [
            "10k nested elements alternating font-size 0 / 14px",
            (n) => '<span style="font-size:0">a<span style="font-size:14px">b'.repeat(Math.min(MAX_EXTRACT_HTML_TAGS / 2, n / 58)) + "x",
        ],
        ["style with many quotes, parens and escapes", (n) => `<p style="${fill("x:'a;(b\\;c';y:url(d;e);z:\\31 0px;", n)}">x</p>y`],
        ["unterminated paren in style", (n) => `<p style="display:none;x:${"(".repeat(n)}">x</p>y`],
        ["300KB style of quotes, parens, backslashes, comment openers and braces", (n) => `<p style="${fill("a:'(\\/*}[{", n)}">x</p>y`],
        ...["{", "(", "'", "/*", "a:b;", "a:[", "x:'a';"].map((unit): [string, (size: number) => string] => [
            `styles just under the postcss cap made of ${JSON.stringify(unit)}`,
            (n) => `<p style="${capStyle(unit)}">x</p>`.repeat(Math.max(1, Math.round(n / MAX_PARSED_STYLE_CHARS))),
        ]),
        ["10k tags each with a style", (n) => fill(`<b style="font-size:0;display:inline flex;opacity:.5;font:14px a">x</b>`, n)],
        ["many styled siblings", (n) => fill('<span style="font-size:0;visibility:hidden;/*c*/display:block!important">t</span>', n)],
        ["huge comment-laden style (within the char cap)", (n) => `<p style="${fill("/*a*/display:/**/none;font-size:0;", n)}">x</p>y`],
        ["bare < run", (n) => fill("<", n)],
        ["unterminated comments", (n) => fill("<!--", n)],
    ];

    it.each(cases)("%s scales linearly with bounded output", (_name, build) => {
        const started = performance.now();
        const out = extractTextFromHtml(build(N));
        expect(performance.now() - started).toBeLessThan(FULL_SIZE_CEILING_MS);
        expect(out.length).toBeLessThanOrEqual(MAX_EXTRACT_HTML_CHARS);
        expectLinearScaling((n) => extractTextFromHtml(build(n)), SCALE);
    }, 60_000);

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
