import sanitizeHtml from "sanitize-html";

/**
 * Allow-list HTML sanitizer for user-authored rich text (TipTap comments, book
 * pages). Use it both before storing and right before rendering with
 * dangerouslySetInnerHTML. Safe in browser and Node (no DOM needed).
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

export function sanitizeRichTextHtml(html: unknown): string {
    if (typeof html !== "string" || html === "") return "";
    return sanitizeHtml(html, RICH_TEXT_OPTIONS);
}
