import { describe, expect, it } from "vitest";
import { APP, isClientFile, listSources, reach } from "./helpers/importGraph";

const LANGUAGES = `${APP}/config/languages.ts`;
const TEXTS = "packages/i18n/src/uiStrings.ts";
const LANGUAGE_LIST = "packages/i18n/src/supportedLocales.ts";
/** They reach the dictionary through a package index but show no text from it. */
const SHOW_NO_SHARED_TEXTS = ["/api/health/", "/payments/success/", "/payments/cancel/", "/books/"];
/** Rendered by the server only. */
const NO_BROWSER_PART = ["/auth/pwa-bridge-done/"];

/** Pages and routes have their own copy of the texts, and so has the browser part of each page. */
describe("the app's languages are loaded wherever texts are shown", () => {
    const isIn = (file: string, folders: string[]) => folders.some((folder) => file.includes(folder));
    const sources = listSources(`${APP}/app`);
    // The public pages are the product's own: it writes their texts itself.
    const entries = sources.filter((file) => /\/(page|route)\.tsx?$/.test(file) && !isIn(file, ["/(product)/", ...SHOW_NO_SHARED_TEXTS]));

    /** A page loads together with the layouts of its folder and the folders above. */
    const withLayouts = (page: string) => [
        page,
        ...sources.filter((file) => file.endsWith("/layout.tsx") && page.startsWith(file.slice(0, -"layout.tsx".length))),
    ];
    const missing = (files: string[]) => {
        const reached = reach(files).cameFrom;
        return (reached.has(TEXTS) || reached.has(LANGUAGE_LIST)) && !reached.has(LANGUAGES);
    };

    it("on the server", () => {
        expect(entries.length).toBeGreaterThan(30);
        expect(entries.filter((file) => missing(file.endsWith(".tsx") ? withLayouts(file) : [file]))).toEqual([]);
    });

    it("in the browser", () => {
        const pages = entries.filter((file) => file.endsWith("/page.tsx") && !isIn(file, NO_BROWSER_PART));
        const browserFiles = (page: string) => [...reach(withLayouts(page)).cameFrom.keys()].filter(isClientFile);
        expect(pages.filter((page) => missing(browserFiles(page)))).toEqual([]);
    });
});
