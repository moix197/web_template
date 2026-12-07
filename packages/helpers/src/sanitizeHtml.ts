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

/** Element is hidden when its inline style sets one of these (value compared after trim/lowercase). */
function isHiddenByInlineStyle(style: string): boolean {
    for (const declaration of style.split(";")) {
        const colon = declaration.indexOf(":");
        if (colon === -1) continue;
        const property = declaration.slice(0, colon).trim().toLowerCase();
        const value = declaration.slice(colon + 1).replace("!important", "").trim().toLowerCase();
        if (property === "display" && value === "none") return true;
        if (property === "visibility" && (value === "hidden" || value === "collapse")) return true;
        if ((property === "font-size" || property === "opacity") && value !== "" && Number.parseFloat(value) === 0) return true;
    }
    return false;
}

function isHiddenElement(attribs: Record<string, string>): boolean {
    return "hidden" in attribs || (typeof attribs.style === "string" && isHiddenByInlineStyle(attribs.style));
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
 */
const PLAIN_TEXT_OPTIONS: sanitizeHtml.IOptions = {
    allowedTags: LINE_BREAK_TAGS,
    allowedAttributes: {},
    disallowedTagsMode: "discard",
    nonTextTags: ["style", "script", "textarea", "option", "noscript", "head", "title", "template", HIDDEN_TAG],
    transformTags: {
        "*": (tagName, attribs) => ({ tagName: isHiddenElement(attribs) ? HIDDEN_TAG : tagName, attribs }),
    },
};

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
 * collapsed. Elements hidden by the `hidden` attribute or an inline style
 * (`display:none`, `visibility:hidden`, `font-size:0`, `opacity:0`) are
 * dropped with their content; hiding via classes or stylesheets is not
 * detected. Input past MAX_EXTRACT_HTML_CHARS / MAX_EXTRACT_HTML_TAGS is
 * ignored, so the cost is linear and the output length is bounded.
 * The output is NOT safe to render as HTML; it is for text sinks such as LLM
 * prompts or search.
 */
export function extractTextFromHtml(html: unknown): string {
    if (typeof html !== "string" || html === "") return "";
    const escaped = sanitizeHtml(capHtmlForExtraction(html), PLAIN_TEXT_OPTIONS);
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
