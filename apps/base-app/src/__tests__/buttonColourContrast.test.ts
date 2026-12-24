import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * The button colours are worked out by the browser from the brand colour
 * (`app/theme-defaults.css`). This reads the numbers from that file and checks
 * that the text is readable (WCAG AA, 4.5:1) whatever the brand colour is.
 */
const css = fs.readFileSync(path.resolve(__dirname, "../app/theme-defaults.css"), "utf8");
const MINIMUM_CONTRAST = 4.5;

const BRAND_COLOURS = {
    blue: "#1d4ed8", "light blue": "#3b82f6", teal: "#168d77", "neon teal": "#1ee5c2", yellow: "#facc15", orange: "#f97316",
    red: "#dc2626", pink: "#ec4899", purple: "#7c3aed", green: "#16a34a", grey: "#777777", white: "#ffffff", black: "#000000",
};

type Rgb = [number, number, number];

const channel = (hex: string, start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
const channels = (hex: string, share = 1): Rgb => [channel(hex, 1) * share, channel(hex, 3) * share, channel(hex, 5) * share];

function luminance([red, green, blue]: Rgb): number {
    const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** How much of the brand colour is left after darkening, e.g. 0.88. */
function brandShare(token: string): number {
    const match = css.match(new RegExp(`${token}: color-mix\\(in srgb, rgb\\(from var\\(--color-third-dark\\) r g b / 1\\) (\\d+)%, black\\)`));
    if (!match) throw new Error(`${token} is not made from the brand colour`);
    return Number(match[1]) / 100;
}

/** The brightness under which the text on `token` is white. */
function whiteTextLimit(textToken: string, surface: string): number {
    const start = css.indexOf(`${textToken}: color(from ${surface} xyz-d65`);
    if (start < 0) throw new Error(`${textToken} does not follow ${surface}`);
    return Number(css.slice(start).match(/\((0\.\d+) - y\)/)?.[1]);
}

describe("button text stays readable with any brand colour", () => {
    const surfaces = [
        { name: "button", text: "--color-button-text", surface: "var(--color-button)", share: () => brandShare("--color-button") },
        { name: "button under the mouse", text: "--color-button-hover-text", surface: "var(--color-button-hover)", share: () => brandShare("--color-button-hover") },
        { name: "button in the plain brand colour", text: "--color-third-dark-text", surface: "var(--color-third-dark)", share: () => 1 },
        { name: "active tab", text: "--color-third-text", surface: "var(--color-third)", share: () => 1 },
        { name: "highlighted choice", text: "--color-accent-text", surface: "hsl(var(--accent))", share: () => 1 },
    ];

    for (const { name, text, surface, share } of surfaces) {
        it.each(Object.entries(BRAND_COLOURS))(`${name}: %s`, (_colour, hex) => {
            const background = luminance(channels(hex, share()));
            const textLuminance = background < whiteTextLimit(text, surface) ? 1 : 0;
            expect(contrast(background, textLuminance)).toBeGreaterThanOrEqual(MINIMUM_CONTRAST);
        });
    }

    it("keeps white text on the blue and teal brands, also under the mouse", () => {
        for (const hex of [BRAND_COLOURS.blue, BRAND_COLOURS["light blue"], BRAND_COLOURS.teal]) {
            for (const token of ["--color-button", "--color-button-hover"]) {
                const background = luminance(channels(hex, brandShare(token)));
                expect(background).toBeLessThan(whiteTextLimit(`${token}-text`, `var(${token})`));
            }
        }
    });

    it("falls back to white text in a browser that cannot work it out", () => {
        const beforeSupports = css.slice(0, css.indexOf("@supports"));
        expect(beforeSupports).toContain("--color-button-text: #fff;");
        expect(beforeSupports).toContain("--color-button-hover-text: #fff;");
    });
});
