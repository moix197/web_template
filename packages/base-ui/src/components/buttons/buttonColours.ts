/** What a button is painted with, as far as its text colour is concerned. */
type Surface = "brand" | "strong" | "light" | "inverse" | "seeThrough";

// Written out in full: Tailwind only generates classes it finds in the source.
const TEXT: Record<Surface, { rest: string; hover: string }> = {
    brand: { rest: "text-button-text", hover: "hover:text-button-hover-text" },
    strong: { rest: "text-white", hover: "hover:text-white" },
    light: { rest: "text-secondary", hover: "hover:text-secondary" },
    inverse: { rest: "text-primary", hover: "hover:text-primary" },
    // What is behind the button is not known, so only the hover follows the page.
    seeThrough: { rest: "text-white", hover: "hover:text-secondary dark:hover:text-primary" },
};

function surfaceOf(colour: string): Surface {
    if (/^(third|third-dark|button|button-hover)(\/\d+)?$/.test(colour)) return "brand";
    if (/^([a-z]+-[5-9]\d0|black|error|error-strong|success|success-strong|destructive|action|action-hover)$/.test(colour)) return "strong";
    if (colour === "secondary") return "inverse";
    if (/^(primary|fourth|background|white|gray-hover|third-darker|[a-z]+-(50|[1-4]00))$/.test(colour)) return "light";
    return "seeThrough";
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
