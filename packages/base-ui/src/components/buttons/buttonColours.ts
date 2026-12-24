/** What a button is painted with, as far as its text colour is concerned. */
type Surface = "brand" | "thirdDark" | "third" | "strong" | "pale" | "page" | "inverse" | "seeThrough";

// Written out in full: Tailwind only generates classes it finds in the source.
const TEXT: Record<Surface, { rest: string; hover: string }> = {
    brand: { rest: "text-button-text", hover: "hover:text-button-hover-text" },
    thirdDark: { rest: "text-third-dark-text", hover: "hover:text-third-dark-text" },
    third: { rest: "text-third-text", hover: "hover:text-third-text" },
    strong: { rest: "text-white", hover: "hover:text-white" },
    pale: { rest: "text-gray-900", hover: "hover:text-gray-900" },
    page: { rest: "text-secondary", hover: "hover:text-secondary" },
    inverse: { rest: "text-primary", hover: "hover:text-primary" },
    // What is behind the button is not known, so only the hover follows the page.
    seeThrough: { rest: "text-white", hover: "hover:text-secondary dark:hover:text-primary" },
};

/** Tailwind colours that are too bright for white text until shade 700; the greys are dark enough from 500, the rest from 600. */
const BRIGHT = /^(orange|amber|yellow|lime|green|emerald|teal|cyan|sky)$/;
const GREY = /^(slate|gray|zinc|neutral|stone)$/;

function surfaceOfShade(name: string, shade: number): Surface {
    const whiteFrom = BRIGHT.test(name) ? 700 : GREY.test(name) ? 500 : 600;
    return shade >= whiteFrom ? "strong" : "pale";
}

function surfaceOf(colour: string): Surface {
    if (/^button(-hover)?$/.test(colour)) return "brand";
    if (colour === "third-dark") return "thirdDark";
    if (colour === "third") return "third";
    if (colour === "secondary") return "inverse";
    if (colour === "white") return "pale";
    if (/^(black|error|error-strong|destructive)$/.test(colour)) return "strong";
    // These follow the light or dark page, and so does the text.
    if (/^(primary|fourth|background|gray-hover|third-darker)$/.test(colour)) return "page";
    const [, name, shade] = colour.match(/^([a-z]+)-(\d{2,3})$/) ?? [];
    return name && shade ? surfaceOfShade(name, Number(shade)) : "seeThrough";
}

interface Background {
    readonly colour: string;
    readonly important: boolean;
}

/** The background that wins among the caller's classes: an `!important` one, else the last one. */
function findBackground(className: string, isHover: boolean): Background | undefined {
    const pattern = isHover ? /^hover:(!?)bg-(.+)$/ : /^(!?)bg-(.+)$/;
    const found = className.split(/\s+/).flatMap((name) => {
        const match = name.match(pattern);
        return match?.[2] ? [{ colour: match[2], important: match[1] === "!" }] : [];
    });
    return found.filter(({ important }) => important).at(-1) ?? found.at(-1);
}

/**
 * The text classes that can be read on the button's background, at rest and
 * under the mouse, for the brand colours or the background set in `className`.
 * A text colour in `className` still wins (class merging in `Button`).
 */
export function getButtonTextClasses(className: string): string {
    const rest = findBackground(className, false);
    const hover = findBackground(className, true) ?? (rest?.important ? rest : undefined);
    const restText = TEXT[rest ? surfaceOf(rest.colour) : "brand"].rest;
    const hoverText = TEXT[hover ? surfaceOf(hover.colour) : "brand"].hover;
    return `${restText} ${hoverText}`;
}
