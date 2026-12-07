import sanitizeHtml from "sanitize-html";
import { parse as parseCss } from "postcss";
import type { Declaration, Root } from "postcss";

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

export interface VisibilityStyle {
    display?: DisplayValue;
    visibility?: VisibilityValue;
    fontSize?: FontSizeValue;
    opacityZero?: boolean;
    /** Fail closed: an unparseable style with a hiding piece, or a backslash where legit email never has one. */
    forceHidden?: boolean;
}

/** Longer values of the tracked properties are ignored (keeps the value regexes trivially linear). */
const MAX_STYLE_VALUE_CHARS = 64;
/** The `font` shorthand also lists families, so it may be longer; each token is still capped. */
const MAX_FONT_SHORTHAND_CHARS = 256;
/**
 * Longer style attributes are not given to postcss; they take the parse-error
 * fallback instead. postcss measured linear on adversarial input (300KB of
 * quotes, parens, `{`, comment openers, backslashes: 0-120ms), so this is a
 * defensive bound far above real inline styles, not a performance fix.
 */
export const MAX_PARSED_STYLE_CHARS = 32_768;
/** Numbers from raw ASCII digits only (escapes are rejected before this). */
const CSS_NUMBER = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z]+|%)?$/;
/** Single-keyword `display` values browsers support (legacy and one-keyword forms). */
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
/** `font` shorthand keywords allowed before the size (style / variant / weight / stretch). */
const FONT_PREFIX_KEYWORDS = new Set([
    "normal", "italic", "oblique", "small-caps", "bold", "bolder", "lighter",
    "ultra-condensed", "extra-condensed", "condensed", "semi-condensed",
    "semi-expanded", "expanded", "extra-expanded", "ultra-expanded",
]);
/** At most style, variant, weight and stretch precede the size. */
const MAX_FONT_PREFIX_TOKENS = 4;
const FONT_WEIGHT_NUMBER = /^\d+(?:\.\d+)?$/;
/** Properties whose values decide visibility (exact names; vendor-prefixed / custom ones are ignored) and the field each sets. */
const STYLE_KEY_BY_PROPERTY = new Map<string, Exclude<keyof VisibilityStyle, "forceHidden">>([
    ["display", "display"],
    ["visibility", "visibility"],
    ["opacity", "opacityZero"],
    ["font-size", "fontSize"],
    ["font", "fontSize"],
]);
/** Functions whose result depends on the page (custom properties, environment, attributes). */
const SUBSTITUTION_FUNCTIONS = new Set(["var", "env", "attr"]);
/** Math functions: their result is a real size we do not compute (`calc(0px)` is a known gap). */
const MATH_FUNCTIONS = new Set(["calc", "clamp", "min", "max"]);
/** Function names in a value; values are capped (MAX_FONT_SHORTHAND_CHARS), so the scan stays bounded. */
const FUNCTION_NAME = /([a-z-]*)\(/g;

type FunctionKind = "none" | "substitution" | "math" | "other";

/** Which kind of functions `value` (lower case) uses: substitution beats math beats none. */
function functionKind(value: string): FunctionKind {
    if (!value.includes("(")) return "none";
    let kind: FunctionKind = "math";
    const names = new RegExp(FUNCTION_NAME.source, "g");
    for (let match = names.exec(value); match !== null; match = names.exec(value)) {
        if (SUBSTITUTION_FUNCTIONS.has(match[1])) return "substitution";
        if (match[1] !== "" && !MATH_FUNCTIONS.has(match[1])) kind = "other";
    }
    return kind;
}

/** Lower case, CSS whitespace (space, tab, LF, CR, FF) collapsed and trimmed; NBSP and others are kept (invalid keywords). */
function normalizeCssValue(value: string): string {
    return value.toLowerCase().replace(/[ \t\n\r\f]+/g, " ").replace(/^ | $/g, "");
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
 * display: only values browsers support count; anything else, including any
 * function (var(), ...), is ignored, so it never cancels an earlier `none`.
 */
function parseDisplay(value: string): DisplayValue | null {
    if (value === "none" || DISPLAY_CHILDLESS.has(value)) return "none";
    if (value === "revert" || value === "revert-layer") return "revert";
    if (DISPLAY_SINGLE_KEYWORDS.has(value)) return "shown";
    const tokens = value.split(" ");
    return tokens.length >= 2 && tokens.length <= 3 && isMultiKeywordDisplay(tokens) ? "shown" : null;
}

/**
 * visibility: hidden|collapse hide, visible/initial show, inherit / unset /
 * revert inherit; var()/env()/attr() inherit (an undefined var() is unset,
 * and visibility inherits); other functions and junk are ignored.
 */
function parseVisibility(value: string): VisibilityValue | null {
    if (value === "hidden" || value === "collapse") return "hidden";
    if (value === "visible" || value === "initial") return "visible";
    if (VISIBILITY_SHOWN.has(value)) return "inherit";
    return functionKind(value) === "substitution" ? "inherit" : null;
}

/** font-size from a number: zero (any valid unit), non-zero absolute, relative (inherit), or invalid. */
function parseFontSizeNumber(value: string): FontSizeValue | null {
    const match = CSS_NUMBER.exec(value);
    if (!match) return null;
    const amount = Number(match[1]);
    const unit = match[2];
    if (!(amount >= 0)) return null;
    if (amount === 0) return unit === undefined || RELATIVE_FONT_UNITS.has(unit) || ABSOLUTE_FONT_UNITS.has(unit) ? "zero" : null;
    if (unit !== undefined && RELATIVE_FONT_UNITS.has(unit)) return "inherit";
    return unit !== undefined && ABSOLUTE_FONT_UNITS.has(unit) ? "nonzero" : null;
}

/** Effect of the functions in a font-size / font value: substitution inherits, math counts as non-zero, others are invalid. */
function fontSizeFromFunctions(value: string): FontSizeValue | null {
    const kind = functionKind(value);
    return kind === "substitution" ? "inherit" : kind === "math" ? "nonzero" : null;
}

/**
 * font-size: zero (any valid unit) / non-zero absolute / relative to the
 * parent (inherit its zero-ness); var()/env()/attr() inherit; calc() /
 * clamp() / min() / max() count as non-zero (`calc(0px)` is a known gap);
 * negative and other invalid values are ignored.
 */
function parseFontSize(value: string): FontSizeValue | null {
    if (FONT_SIZE_KEYWORDS.has(value)) return "nonzero";
    if (INHERITING_KEYWORDS.has(value) || value === "larger" || value === "smaller") return "inherit";
    if (value.length > MAX_STYLE_VALUE_CHARS) return null;
    return value.includes("(") ? fontSizeFromFunctions(value) : parseFontSizeNumber(value);
}

/** A style / variant / weight / stretch token of the `font` shorthand (weights are numbers 1-1000). */
function isFontPrefixToken(token: string): boolean {
    if (FONT_PREFIX_KEYWORDS.has(token)) return true;
    return FONT_WEIGHT_NUMBER.test(token) && Number(token) >= 1 && Number(token) <= 1000;
}

/** Index after the optional `/line-height` that follows the size token at `sizeIndex`, or -1 when it is malformed. */
function skipLineHeight(tokens: string[], sizeIndex: number): number {
    const slash = tokens[sizeIndex].indexOf("/");
    let next = sizeIndex + 1;
    if (slash !== -1) {
        if (slash < tokens[sizeIndex].length - 1) return next;
        return next < tokens.length ? next + 1 : -1;
    }
    if (next >= tokens.length || !tokens[next].startsWith("/")) return next;
    if (tokens[next] !== "/") return next + 1;
    next++;
    return next < tokens.length ? next + 1 : -1;
}

/**
 * Size from the `font` shorthand, which browsers only accept as
 * `[style|variant|weight|stretch]{0,4} size[/line-height] family...`:
 * anything else before the size (quotes, a family) makes it invalid, and so
 * do a missing family or a keyword after the size. Functions as for
 * font-size; system fonts are non-zero; `inherit` etc. inherit.
 * Linear (one pass over tokens).
 */
function parseFontShorthand(value: string): FontSizeValue | null {
    if (value.length > MAX_FONT_SHORTHAND_CHARS) return null;
    if (INHERITING_KEYWORDS.has(value)) return "inherit";
    if (value === "initial" || SYSTEM_FONT_KEYWORDS.has(value)) return "nonzero";
    if (value.includes("(")) return fontSizeFromFunctions(value);
    const tokens = value.split(" ");
    let index = 0;
    while (index < tokens.length && index < MAX_FONT_PREFIX_TOKENS && isFontPrefixToken(tokens[index])) index++;
    if (index >= tokens.length) return null;
    const sizeToken = tokens[index];
    const size = sizeToken.split("/", 1)[0];
    if (size === "" || INHERITING_KEYWORDS.has(size) || size === "initial") return null;
    const familyStart = skipLineHeight(tokens, index);
    if (familyStart === -1 || familyStart >= tokens.length) return null;
    for (let family = familyStart; family < tokens.length; family++) {
        if (isFontPrefixToken(tokens[family])) return null;
    }
    return parseFontSize(size);
}

/**
 * opacity: true when 0 or below (negative clamps to 0), false for any other
 * valid number/percentage or keyword; any function counts as not zero
 * (visible); invalid values are ignored.
 */
function parseOpacityZero(value: string): boolean | null {
    if (INHERITING_KEYWORDS.has(value) || value === "initial") return false;
    if (value.includes("(")) return false;
    if (value.length > MAX_STYLE_VALUE_CHARS) return null;
    const match = CSS_NUMBER.exec(value);
    if (!match || (match[2] !== undefined && match[2] !== "%")) return null;
    const amount = Number(match[1]);
    return Number.isNaN(amount) ? null : amount <= 0;
}

type StyleKey = Exclude<keyof VisibilityStyle, "forceHidden">;

/** Sets the field for `property` on `style` when `value` is valid for it; returns the field, or null when invalid. */
function applyDeclaration(style: VisibilityStyle, property: string, value: string): StyleKey | null {
    switch (property) {
        case "display": {
            const parsed = value.length > MAX_STYLE_VALUE_CHARS || value.includes("(") ? null : parseDisplay(value);
            if (parsed === null) return null;
            style.display = parsed;
            return "display";
        }
        case "visibility": {
            const parsed = value.length > MAX_STYLE_VALUE_CHARS ? null : parseVisibility(value);
            if (parsed === null) return null;
            style.visibility = parsed;
            return "visibility";
        }
        case "font-size":
        case "font": {
            const parsed = property === "font" ? parseFontShorthand(value) : parseFontSize(value);
            if (parsed === null) return null;
            style.fontSize = parsed;
            return "fontSize";
        }
        case "opacity": {
            const parsed = parseOpacityZero(value);
            if (parsed === null) return null;
            style.opacityZero = parsed;
            return "opacityZero";
        }
        default:
            return null;
    }
}

/** `value` without its quoted strings (font family names may legitimately hold a backslash). */
function withoutQuotedStrings(value: string): string {
    return value.replace(/"[^"]*"|'[^']*'/g, "");
}

/**
 * Backslash rule: escapes in a tracked property name or value are never
 * decoded; legit email never escapes them, so the element fails closed.
 */
function hasForbiddenEscape(property: string, rawValue: string): boolean {
    if (property.includes("\\")) return true;
    const name = property.toLowerCase();
    if (!STYLE_KEY_BY_PROPERTY.has(name)) return false;
    return (name === "font" ? withoutQuotedStrings(rawValue) : rawValue).includes("\\");
}

/** `text` without CSS comments; an unclosed comment runs to the end. Linear (indexOf only). */
function stripCssComments(text: string): string {
    let result = "";
    let position = 0;
    for (let start = text.indexOf("/*"); start !== -1; start = text.indexOf("/*", position)) {
        result += text.slice(position, start);
        const end = text.indexOf("*/", start + 2);
        if (end === -1) return result;
        position = end + 2;
    }
    return result + text.slice(position);
}

const CSS_WHITESPACE_EDGES = /^[ \t\n\r\f]+|[ \t\n\r\f]+$/g;
const TRAILING_IMPORTANT = / ?! ?important$/;

/** Whether one naive `prop:value` piece is a tracked property whose value hides the element. */
function isHidingPiece(piece: string): boolean {
    const colon = piece.indexOf(":");
    if (colon === -1) return false;
    const property = piece.slice(0, colon).replace(CSS_WHITESPACE_EDGES, "").toLowerCase();
    if (!STYLE_KEY_BY_PROPERTY.has(property)) return false;
    const value = normalizeCssValue(piece.slice(colon + 1)).replace(TRAILING_IMPORTANT, "");
    const style: VisibilityStyle = {};
    applyDeclaration(style, property, value);
    return style.display === "none" || style.visibility === "hidden" || style.fontSize === "zero" || style.opacityZero === true;
}

function hasHidingPiece(text: string): boolean {
    return text.split(/[;{}]/).some(isHidingPiece);
}

/**
 * Fallback for a style postcss cannot parse (or over MAX_PARSED_STYLE_CHARS,
 * or with a declaration shape browsers reject): hidden when any backslash is
 * present, or when any naive piece (split on `;`, `{`, `}`, with and without
 * comments) is a tracked property with a hiding value; otherwise no style at
 * all (the element inherits; non-hiding pieces never re-enable anything).
 * Linear. Exported for tests.
 */
export function unparseableStyle(style: string): VisibilityStyle {
    if (style.includes("\\")) return { forceHidden: true };
    return hasHidingPiece(stripCssComments(style)) || hasHidingPiece(style) ? { forceHidden: true } : {};
}

/** One declaration of an inline style, as postcss reports it. */
export interface StyleDeclaration {
    prop: string;
    value: string;
    important: boolean;
}

/**
 * Visibility from parsed declarations, as a browser resolves them: the last
 * valid declaration wins, an `!important` one beats later normal ones,
 * invalid values are ignored, and a backslash in a property name or tracked
 * value hides the element. Exported for tests (differential reference).
 */
export function resolveVisibilityDeclarations(declarations: StyleDeclaration[]): VisibilityStyle {
    const result: VisibilityStyle = {};
    const important = new Set<StyleKey>();
    for (const declaration of declarations) {
        if (hasForbiddenEscape(declaration.prop, declaration.value)) return { forceHidden: true };
        const property = declaration.prop.toLowerCase();
        const key = STYLE_KEY_BY_PROPERTY.get(property);
        if (key === undefined || (important.has(key) && !declaration.important)) continue;
        const applied = applyDeclaration(result, property, normalizeCssValue(declaration.value));
        if (applied !== null && declaration.important) important.add(key);
    }
    return result;
}

/** Before a declaration: whitespace and empty declarations (`;`) only. */
const DECLARATION_PREFIX = /^[ \t\n\r\f;]*$/;
const CSS_COLON_SEPARATOR = /^[ \t\n\r\f]*:[ \t\n\r\f]*$/;

/**
 * Whether postcss read the declaration the way a browser would. postcss is
 * lenient where browsers are not: `:display:block` becomes `display` (colon
 * kept in `raws.before`) and `display !:block` becomes `display` (`!` in
 * `raws.between`); a browser ignores both. Such styles take the parse-error
 * fallback.
 */
function isWellFormedDeclaration(node: Declaration): boolean {
    const between = stripCssComments(node.raws.between ?? "");
    return DECLARATION_PREFIX.test(node.raws.before ?? "") && CSS_COLON_SEPARATOR.test(between);
}

/**
 * The visibility-related properties of an inline style. postcss tokenizes it
 * as a root-level declaration list (strings, url(), brackets and comments
 * handled as CSS does; nested rules / at-rules are ignored, as a browser
 * ignores them in a style attribute). Styles postcss rejects, or longer than
 * MAX_PARSED_STYLE_CHARS, take the unparseableStyle fallback.
 * Exported for tests.
 */
export function parseVisibilityStyle(style: string): VisibilityStyle {
    if (style.length > MAX_PARSED_STYLE_CHARS) return unparseableStyle(style);
    let root: Root;
    try {
        // map:false, as sanitize-html does: never decode a `sourceMappingURL` annotation from the email.
        root = parseCss(style, { map: false });
    } catch {
        return unparseableStyle(style);
    }
    const declarations: StyleDeclaration[] = [];
    for (const node of root.nodes) {
        if (node.type !== "decl") continue;
        if (!isWellFormedDeclaration(node)) return unparseableStyle(style);
        declarations.push({ prop: node.prop, value: node.value, important: node.important === true });
    }
    return resolveVisibilityDeclarations(declarations);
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
        dropSubtree: style.forceHidden === true || style.display === "none" || style.opacityZero === true || hiddenAttribute,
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
 * via the `font` shorthand or `<font size>`) / `visibility:visible`. Styles
 * are tokenized by postcss; only valid values count; unparseable or escaped
 * hiding-related styles fail closed (see parseVisibilityStyle and the
 * README for the per-property rules). Hiding via classes or stylesheets is
 * not detected.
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
