/**
 * What core needs from the app-owned `@moix197/product`. Core owns these types.
 * A field added later must be optional, so an app that does not set it still builds.
 */
import type { ConfigIcon } from "./config";

export interface ProductBrand {
    /** The app's name: sign-in page, dashboard, emails and the installed app. */
    readonly name: string;
    /** Browser tab title of pages without their own. */
    readonly title: string;
    /** Search-result text of pages without their own. */
    readonly description: string;
    /** Short description of the installed app. */
    readonly tagline: string;
    /** Browser and installed-app bar (hex). */
    readonly themeColor: string;
    /** Installed-app splash screen (hex). */
    readonly backgroundColor: string;
    /** Buttons and links in emails (6-digit hex); blue when not set. */
    readonly emailColor?: string;
}

/** The panel next to the sign-in form. */
export interface ProductSignInPanel {
    readonly title: string;
    readonly subtitle: string;
    readonly features: readonly {
        readonly icon: ConfigIcon;
        readonly title: string;
        readonly description: string;
    }[];
}

/** A public page of the app's own, for search engines. */
export interface ProductSitemapEntry {
    readonly path: `/${string}`;
    readonly changeFrequency?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
    /** 0 to 1. */
    readonly priority?: number;
}

/**
 * Settings only the server reads (`@moix197/product/server`). They never reach
 * the browser. Leave out what the app does not need.
 */
export interface ProductServerSettings {
    /** Public pages to list next to core's home and sign-in pages. */
    readonly sitemap?: readonly ProductSitemapEntry[];
}
