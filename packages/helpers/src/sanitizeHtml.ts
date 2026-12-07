import sanitizeHtml from "sanitize-html";

/**
 * Allow-list HTML sanitizers for user-authored HTML. Use them both before
 * storing and right before rendering with dangerouslySetInnerHTML.
 * Safe in browser and Node (no DOM needed).
 *
 * - sanitizeRichTextHtml: strict profile (comments, richText fields).
 * - sanitizeBookHtml: adds a few inline styles and https video embeds
 *   (YouTube / Vimeo) for book pages. Don't use it for comments.
 *
 * Imported by path (`@moix197/helpers/src/sanitizeHtml`) rather than from the
 * package index so bundles that don't render HTML don't pull sanitize-html in.
 */

const RICH_TEXT_OPTIONS: sanitizeHtml.IOptions = {
    allowedTags: [
        "p", "br", "hr", "span", "div",
        "strong", "b", "em", "i", "u", "s", "strike", "mark", "sub", "sup",
        "code", "pre", "blockquote",
        "ul", "ol", "li",
        "h1", "h2", "h3", "h4", "h5", "h6",
        "a", "img",
    ],
    allowedAttributes: {
        "*": ["class"],
        a: ["href", "target", "rel"],
        img: ["src", "alt", "title", "width", "height"],
        // TipTap mention nodes
        span: ["data-type", "data-id", "data-label", "data-mention-suggestion-char"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
        // Links opened in a new tab must not get a handle on window.opener.
        a: (tagName, attribs) =>
            attribs.target
                ? { tagName, attribs: { ...attribs, rel: "noopener noreferrer nofollow" } }
                : { tagName, attribs },
    },
};

const COLOR_VALUE = [
    /^#[0-9a-f]{3,8}$/i,
    /^rgba?\(\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*){2,3}\)$/i,
    /^[a-z]{3,20}$/i,
];

const BOOK_EMBED_HOSTS = [
    "www.youtube.com",
    "youtube.com",
    "www.youtube-nocookie.com",
    "youtube-nocookie.com",
    "player.vimeo.com",
];

const BOOK_OPTIONS: sanitizeHtml.IOptions = {
    ...RICH_TEXT_OPTIONS,
    allowedTags: [...(RICH_TEXT_OPTIONS.allowedTags as string[]), "iframe"],
    allowedAttributes: {
        ...(RICH_TEXT_OPTIONS.allowedAttributes as Record<string, string[]>),
        "*": ["class", "style"],
        iframe: ["src", "width", "height", "title", "allow", "allowfullscreen", "frameborder"],
    },
    allowedStyles: {
        "*": {
            color: COLOR_VALUE,
            "background-color": COLOR_VALUE,
            "text-align": [/^(left|right|center|justify)$/],
            "font-weight": [/^(normal|bold|bolder|lighter|[1-9]00)$/],
            "font-style": [/^(normal|italic|oblique)$/],
            "text-decoration": [/^(none|underline|overline|line-through)( (underline|overline|line-through))*$/],
        },
    },
    allowedSchemesByTag: { img: ["http", "https"], iframe: ["https"] },
    allowedIframeHostnames: BOOK_EMBED_HOSTS,
    allowIframeRelativeUrls: false,
};

export function sanitizeRichTextHtml(html: unknown): string {
    if (typeof html !== "string" || html === "") return "";
    return sanitizeHtml(html, RICH_TEXT_OPTIONS);
}

export function sanitizeBookHtml(html: unknown): string {
    if (typeof html !== "string" || html === "") return "";
    return sanitizeHtml(html, BOOK_OPTIONS);
}

/**
 * extractTextFromHtml reads at most this many characters of its input: email
 * bodies are attacker-sized, and the text is only needed for size-capped sinks.
 */
export const MAX_EXTRACT_HTML_CHARS = 300_000;
/**
 * ...and at most this many tags: the HTML parser's cost grows with the square
 * of the nesting depth (10k nested tags ~30ms; 80k ~0.9s).
 */
export const MAX_EXTRACT_HTML_TAGS = 10_000;

// ─── Inline-style visibility (extractTextFromHtml) ──────────────────────────

/** Effect of one declaration: "inherit" = same as the parent (inherit/unset, or a value relative to it). */
type DisplayValue = "none" | "revert" | "shown";
type VisibilityValue = "hidden" | "visible" | "inherit";
type FontSizeValue = "zero" | "nonzero" | "inherit";

interface VisibilityStyle {
    display?: DisplayValue;
    visibility?: VisibilityValue;
    fontSize?: FontSizeValue;
    opacityZero?: boolean;
}

/** Longer values of the tracked properties are ignored (keeps the value regexes trivially linear). */
const MAX_STYLE_VALUE_CHARS = 64;
/** The `font` shorthand also lists families, so it may be longer; each token is still capped. */
const MAX_FONT_SHORTHAND_CHARS = 256;
const CSS_NUMBER = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z]+|%)?$/;
/** Single-keyword `display` values (legacy and one-keyword forms). */
const DISPLAY_SINGLE_KEYWORDS = new Set([
    "block", "inline", "flow", "flow-root", "table", "flex", "grid", "ruby", "list-item", "contents",
    "inline-block", "inline-flex", "inline-grid", "inline-table",
    "table-row", "table-cell", "table-row-group", "table-header-group", "table-footer-group", "table-caption",
    "ruby-base", "ruby-text",
    "initial", "unset", "inherit",
]);
/** Table columns render none of their content: same effect as display:none. */
const DISPLAY_CHILDLESS = new Set(["table-column", "table-column-group"]);
const DISPLAY_OUTSIDE = new Set(["block", "inline"]);
const DISPLAY_INSIDE = new Set(["flow", "flow-root", "table", "flex", "grid", "ruby"]);
const VISIBILITY_SHOWN = new Set(["visible", "initial", "unset", "inherit", "revert", "revert-layer"]);
/** Units relative to the parent's font size: zero times anything stays zero. */
const RELATIVE_FONT_UNITS = new Set(["em", "%", "ex", "ch", "cap", "ic", "lh"]);
const ABSOLUTE_FONT_UNITS = new Set([
    "px", "pt", "pc", "in", "cm", "mm", "q", "rem", "rex", "rch", "rlh", "vw", "vh", "vmin", "vmax", "vi", "vb",
]);
const FONT_SIZE_KEYWORDS = new Set(["xx-small", "x-small", "small", "medium", "large", "x-large", "xx-large", "xxx-large", "initial"]);
/** `font` shorthand system-font keywords: they set a (non-zero) system size. */
const SYSTEM_FONT_KEYWORDS = new Set(["caption", "icon", "menu", "message-box", "small-caption", "status-bar"]);
const INHERITING_KEYWORDS = new Set(["inherit", "unset", "revert", "revert-layer"]);

/**
 * A value we cannot evaluate statically (calc(), var(), env(); a backslash left after decoding):
 * plausible CSS whose result is unknown. See the per-property rules below.
 */
function isNotUnderstood(value: string): boolean {
    return value.includes("(") || value.includes("\\");
}

/**
 * Declarations of an inline style, split on `;` only outside strings,
 * parentheses (`url(...)`, functions) and backslash escapes, with comments
 * outside strings removed. An unterminated string, parenthesis or comment
 * runs to the end of the attribute (as in CSS). One linear pass.
 */
function splitDeclarations(css: string): string[] {
    const declarations: string[] = [];
    let current = "";
    let quote = "";
    let depth = 0;
    for (let i = 0; i < css.length; i++) {
        const ch = css[i];
        if (ch === "\\") {
            current += css.slice(i, i + 2);
            i++;
        } else if (quote) {
            current += ch;
            if (ch === quote) quote = "";
        } else if (ch === "/" && css[i + 1] === "*") {
            const close = css.indexOf("*/", i + 2);
            if (close === -1) break;
            i = close + 1;
        } else if (ch === ";" && depth === 0) {
            declarations.push(current);
            current = "";
        } else {
            if (ch === '"' || ch === "'") quote = ch;
            else if (ch === "(") depth++;
            else if (ch === ")" && depth > 0) depth--;
            current += ch;
        }
    }
    declarations.push(current);
    return declarations;
}

const CSS_HEX_ESCAPE = /^[0-9a-f]{1,6}/i;

/**
 * `value` with CSS escapes decoded: `\` + 1-6 hex digits (+ one optional
 * whitespace) is that code point (invalid ones become U+FFFD), `\` + any
 * other character is that character; a trailing `\` is kept. Linear.
 */
function decodeCssEscapes(value: string): string {
    if (!value.includes("\\")) return value;
    let out = "";
    for (let i = 0; i < value.length; i++) {
        if (value[i] !== "\\" || i === value.length - 1) {
            out += value[i];
            continue;
        }
        const hex = CSS_HEX_ESCAPE.exec(value.slice(i + 1, i + 7));
        if (!hex) {
            out += value[i + 1];
            i++;
            continue;
        }
        const codePoint = Number.parseInt(hex[0], 16);
        out += codePoint === 0 || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff) ? "�" : String.fromCodePoint(codePoint);
        i += hex[0].length;
        if (/\s/.test(value[i + 1] ?? "")) i++;
    }
    return out;
}

/** Multi-keyword `display` (`inline flex`, `block flow-root`, `list-item block flow`, ...): at most one of each kind. */
function isMultiKeywordDisplay(tokens: string[]): boolean {
    let outside = 0;
    let inside: string | null = null;
    let listItem = 0;
    for (const token of tokens) {
        if (DISPLAY_OUTSIDE.has(token)) outside++;
        else if (DISPLAY_INSIDE.has(token) && inside === null) inside = token;
        else if (token === "list-item") listItem++;
        else return false;
    }
    if (outside > 1 || listItem > 1) return false;
    return listItem === 0 || inside === null || inside === "flow" || inside === "flow-root";
}

/**
 * display: only real values count; anything else, including values we cannot
 * evaluate (var(), escapes), is ignored, so it never cancels an earlier `none`.
 */
function parseDisplay(value: string): DisplayValue | null {
    if (value === "none" || DISPLAY_CHILDLESS.has(value)) return "none";
    if (value === "revert" || value === "revert-layer") return "revert";
    if (DISPLAY_SINGLE_KEYWORDS.has(value)) return "shown";
    const tokens = value.split(/\s+/);
    return tokens.length >= 2 && tokens.length <= 3 && isMultiKeywordDisplay(tokens) ? "shown" : null;
}

/**
 * visibility: hidden|collapse hide, the other keywords show (inherit /
 * unset / revert inherit); a value we cannot evaluate inherits the parent's
 * state (what an undefined var() does: unset, and visibility inherits);
 * anything else is ignored.
 */
function parseVisibility(value: string): VisibilityValue | null {
    if (value === "hidden" || value === "collapse") return "hidden";
    if (value === "visible" || value === "initial") return "visible";
    if (VISIBILITY_SHOWN.has(value)) return "inherit";
    return isNotUnderstood(value) ? "inherit" : null;
}

/**
 * font-size: zero (any valid unit) / non-zero absolute / relative to the
 * parent (inherit its zero-ness); a value we cannot evaluate inherits the
 * parent's state (as an undefined var() does; `calc(0px)` is a known gap);
 * negative and other invalid values are ignored.
 */
function parseFontSize(value: string): FontSizeValue | null {
    if (FONT_SIZE_KEYWORDS.has(value)) return "nonzero";
    if (INHERITING_KEYWORDS.has(value) || value === "larger" || value === "smaller") return "inherit";
    if (value.length > MAX_STYLE_VALUE_CHARS) return null;
    const match = CSS_NUMBER.exec(value);
    if (!match) return isNotUnderstood(value) ? "inherit" : null;
    const amount = Number(match[1]);
    const unit = match[2];
    if (!(amount >= 0)) return null;
    if (amount === 0) return unit === undefined || RELATIVE_FONT_UNITS.has(unit) || ABSOLUTE_FONT_UNITS.has(unit) ? "zero" : null;
    if (unit !== undefined && RELATIVE_FONT_UNITS.has(unit)) return "inherit";
    return unit !== undefined && ABSOLUTE_FONT_UNITS.has(unit) ? "nonzero" : null;
}

/**
 * Size from the `font` shorthand: the first token that is a font-size
 * (optionally `size/line-height`), after any style/weight tokens; system
 * fonts are non-zero; `inherit` etc. inherit. No size token: not-understood
 * values inherit, otherwise ignored. Linear (one pass over tokens).
 */
function parseFontShorthand(value: string): FontSizeValue | null {
    if (value.length > MAX_FONT_SHORTHAND_CHARS) return null;
    if (INHERITING_KEYWORDS.has(value)) return "inherit";
    if (value === "initial" || SYSTEM_FONT_KEYWORDS.has(value)) return "nonzero";
    for (const token of value.split(/\s+/)) {
        const slash = token.indexOf("/");
        const size = slash === -1 ? token : token.slice(0, slash);
        if (size === "" || INHERITING_KEYWORDS.has(size) || size === "initial") continue;
        const parsed = parseFontSize(size);
        if (parsed !== null) return parsed;
    }
    return isNotUnderstood(value) ? "inherit" : null;
}

/**
 * opacity: true when 0 or below (negative clamps to 0), false for any other
 * valid number/percentage or keyword; a value we cannot evaluate counts as
 * not zero (visible); invalid values are ignored.
 */
function parseOpacityZero(value: string): boolean | null {
    if (INHERITING_KEYWORDS.has(value) || value === "initial") return false;
    if (value.length > MAX_STYLE_VALUE_CHARS) return null;
    const match = CSS_NUMBER.exec(value);
    if (!match) return isNotUnderstood(value) ? false : null;
    if (match[2] !== undefined && match[2] !== "%") return null;
    const amount = Number(match[1]);
    return Number.isNaN(amount) ? null : amount <= 0;
}

/**
 * `value` (CSS escapes decoded when within MAX_FONT_SHORTHAND_CHARS, lower
 * case) without a trailing `!important` (any case, `! important` too), and
 * whether it had one.
 */
function splitImportant(rawValue: string): { value: string; important: boolean } {
    const trimmed = rawValue.trim();
    const value = (trimmed.length <= MAX_FONT_SHORTHAND_CHARS ? decodeCssEscapes(trimmed) : trimmed).trim().toLowerCase();
    if (!value.endsWith("important")) return { value, important: false };
    const head = value.slice(0, -"important".length).trimEnd();
    return head.endsWith("!") ? { value: head.slice(0, -1).trim(), important: true } : { value, important: false };
}

type StyleKey = keyof VisibilityStyle;

/** The VisibilityStyle field a property sets (`font` sets the font size). */
const STYLE_KEY_BY_PROPERTY: Record<string, StyleKey> = {
    display: "display",
    visibility: "visibility",
    "font-size": "fontSize",
    font: "fontSize",
    opacity: "opacityZero",
};

/** Sets the field for `property` on `style` when `value` is valid for it; false when invalid or not tracked. */
function applyDeclaration(style: VisibilityStyle, property: string, value: string): boolean {
    switch (property) {
        case "display": {
            const parsed = value.length > MAX_STYLE_VALUE_CHARS ? null : parseDisplay(value);
            if (parsed !== null) style.display = parsed;
            return parsed !== null;
        }
        case "visibility": {
            const parsed = value.length > MAX_STYLE_VALUE_CHARS ? null : parseVisibility(value);
            if (parsed !== null) style.visibility = parsed;
            return parsed !== null;
        }
        case "font-size":
        case "font": {
            const parsed = property === "font" ? parseFontShorthand(value) : parseFontSize(value);
            if (parsed !== null) style.fontSize = parsed;
            return parsed !== null;
        }
        case "opacity": {
            const parsed = parseOpacityZero(value);
            if (parsed !== null) style.opacityZero = parsed;
            return parsed !== null;
        }
        default:
            return false;
    }
}

/**
 * The visibility-related properties of an inline style, as a browser resolves
 * them: the last valid declaration wins, an `!important` one beats later
 * normal ones, invalid values are ignored. Linear in the style length.
 */
function parseVisibilityStyle(style: string): VisibilityStyle {
    const result: VisibilityStyle = {};
    const important = new Set<StyleKey>();
    for (const declaration of splitDeclarations(style)) {
        const colon = declaration.indexOf(":");
        if (colon === -1) continue;
        const property = declaration.slice(0, colon).trim().toLowerCase();
        const key = STYLE_KEY_BY_PROPERTY[property];
        if (key === undefined || !Object.prototype.hasOwnProperty.call(STYLE_KEY_BY_PROPERTY, property)) continue;
        const { value, important: isImportant } = splitImportant(declaration.slice(colon + 1));
        if (important.has(key) && !isImportant) continue;
        if (applyDeclaration(result, property, value) && isImportant) important.add(key);
    }
    return result;
}

/** `<font size>`: any numeric size (1-7, +n, -n; clamped by browsers) is a non-zero size. */
const FONT_SIZE_ATTRIBUTE = /^\s*[+-]?\d/;

function fontSizeOf(name: string, attribs: Record<string, string>, style: VisibilityStyle): FontSizeValue | undefined {
    if (style.fontSize !== undefined) return style.fontSize;
    const size = attribs.size;
    return name === "font" && typeof size === "string" && FONT_SIZE_ATTRIBUTE.test(size) ? "nonzero" : undefined;
}

/** Inherited visibility state of an open element (see extractTextFromHtml). */
interface ElementState {
    name: string;
    fontSizeZero: boolean;
    visibilityHidden: boolean;
    /** display:none, opacity:0, or `hidden` not overridden by an inline display. */
    dropSubtree: boolean;
}

const ROOT_STATE: ElementState = { name: "", fontSizeZero: false, visibilityHidden: false, dropSubtree: false };

function hasOwnAttribute(attribs: Record<string, string>, name: string): boolean {
    return Object.prototype.hasOwnProperty.call(attribs, name);
}

function elementState(name: string, attribs: Record<string, string>, parent: ElementState): ElementState {
    const style = typeof attribs.style === "string" ? parseVisibilityStyle(attribs.style) : {};
    const hiddenAttribute = hasOwnAttribute(attribs, "hidden") && style.display !== "shown";
    const fontSize = fontSizeOf(name, attribs, style);
    return {
        name,
        fontSizeZero: fontSize === undefined || fontSize === "inherit" ? parent.fontSizeZero : fontSize === "zero",
        visibilityHidden: style.visibility === undefined || style.visibility === "inherit" ? parent.visibilityHidden : style.visibility === "hidden",
        dropSubtree: style.display === "none" || style.opacityZero === true || hiddenAttribute,
    };
}

/**
 * Renamed-to tag for hidden elements: listed in nonTextTags, so its whole
 * subtree is dropped. sanitize-html does not clear the rename of a discarded
 * tag, so the next allowed closing tag at the same depth is emitted under this
 * name: it must match EMITTED_TAG (it then counts as a line break).
 */
const HIDDEN_TAG = "xhidden0";

/** Tags after which a line break is kept, so paragraphs and list items stay apart. */
const LINE_BREAK_TAGS = ["br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "table", "ul", "ol"];

/**
 * Only the line-break tags survive, without attributes, so sanitize-html emits
 * them in a fixed form (`<p>`, `</p>`, `<br />`); every other `<` is escaped.
 *
 * Hidden content: sanitize-html's onOpenTag / onCloseTag hooks mirror
 * htmlparser2's element stack (balanced: every open gets a close, implied or
 * not), so `stack` holds the inherited font-size / visibility state of the
 * current element. Subtrees that no descendant can make visible (display:none,
 * opacity:0, `hidden`) are dropped whole via HIDDEN_TAG; text whose inherited
 * font-size is 0 or visibility hidden is dropped by textFilter, so a
 * descendant's own font-size / `visibility:visible` shows it again. One push /
 * pop per tag (at most MAX_EXTRACT_HTML_TAGS): linear.
 */
function plainTextOptions(): sanitizeHtml.IOptions {
    const stack: ElementState[] = [ROOT_STATE];
    const current = (): ElementState => stack[stack.length - 1];
    return {
        allowedTags: LINE_BREAK_TAGS,
        allowedAttributes: {},
        disallowedTagsMode: "discard",
        nonTextTags: ["style", "script", "textarea", "option", "noscript", "head", "title", "template", HIDDEN_TAG],
        onOpenTag: (name, attribs) => {
            stack.push(elementState(name, attribs, current()));
        },
        onCloseTag: (name) => {
            if (stack.length > 1 && current().name === name) stack.pop();
        },
        transformTags: {
            "*": (tagName, attribs) => ({ tagName: current().dropSubtree ? HIDDEN_TAG : tagName, attribs }),
        },
        textFilter: (text) => (current().fontSizeZero || current().visibilityHidden ? "" : text),
    };
}

/** The normalized tags sanitize-html emits for PLAIN_TEXT_OPTIONS (bounded, no open-ended scan). */
const EMITTED_TAG = /<(\/?)[a-z0-9]{1,10}( \/)?>/g;

// sanitize-html re-escapes these in text; the result is plain text, never HTML.
const ESCAPED_ENTITY = /&(?:lt|gt|quot|amp|#39|#x27);/g;
const UNESCAPED: Record<string, string> = {
    "&lt;": "<", "&gt;": ">", "&quot;": '"', "&amp;": "&", "&#39;": "'", "&#x27;": "'",
};

/** Cuts attacker-sized HTML to MAX_EXTRACT_HTML_CHARS and MAX_EXTRACT_HTML_TAGS, before any parsing. */
function capHtmlForExtraction(html: string): string {
    const capped = html.length > MAX_EXTRACT_HTML_CHARS ? html.slice(0, MAX_EXTRACT_HTML_CHARS) : html;
    let at = -1;
    for (let tags = 0; tags <= MAX_EXTRACT_HTML_TAGS; tags++) {
        at = capped.indexOf("<", at + 1);
        if (at === -1) return capped;
    }
    return capped.slice(0, at);
}

/**
 * Plain text of an HTML document (e.g. an HTML-only email body): tags and
 * script/style contents dropped, block ends kept as line breaks, whitespace
 * collapsed. Hidden content is dropped as a browser would hide it, from the
 * `hidden` attribute and inline styles only: elements with `display:none`,
 * `opacity:0` or `hidden` (unless an inline `display` overrides it) with
 * their whole content; text whose inherited `font-size` is 0 or `visibility`
 * is hidden/collapse, unless a descendant sets its own non-zero size (also
 * via the `font` shorthand or `<font size>`) / `visibility:visible`. Only
 * valid values count (CSS escapes decoded); values that cannot be evaluated
 * (calc(), var()) inherit for font-size / font / visibility, count as
 * visible for opacity and are ignored for display. Hiding via classes or stylesheets is not detected.
 * Input past MAX_EXTRACT_HTML_CHARS / MAX_EXTRACT_HTML_TAGS is ignored, so
 * the cost is linear and the output length is bounded.
 * The output is NOT safe to render as HTML; it is for text sinks such as LLM
 * prompts or search.
 */
export function extractTextFromHtml(html: unknown): string {
    if (typeof html !== "string" || html === "") return "";
    const escaped = sanitizeHtml(capHtmlForExtraction(html), plainTextOptions());
    return escaped
        .replace(EMITTED_TAG, (_tag, closing: string, selfClosing: string | undefined) => (closing || selfClosing ? "\n" : ""))
        .replace(ESCAPED_ENTITY, (entity) => UNESCAPED[entity] ?? entity)
        .replace(/[^\S\n]+/g, " ")
        .split("\n")
        .map((line) => line.trim())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}
