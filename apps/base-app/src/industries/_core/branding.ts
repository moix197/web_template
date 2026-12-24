/**
 * Per-industry dashboard branding: pure and client-safe.
 *
 * Every field falls back to the default on its own, and unsafe values are
 * dropped here so they never reach the DOM (`document.title` aside, the colour
 * ends up in a CSS variable and the logo in an `<img src>`).
 */
import { brand } from "@moix197/product";

/** What an industry entry may declare (`IndustryDefinition.branding`). */
export interface IndustryBranding {
    readonly appName?: string;
    /** Site-relative path, e.g. `/brands/acme.svg`. */
    readonly logo?: string;
    /** Hex colour: `#rgb`, `#rrggbb` or `#rrggbbaa`. */
    readonly primaryColor?: string;
}

export interface ResolvedBranding {
    readonly appName: string;
    readonly logo?: string;
    readonly primaryColor?: string;
}

/** The app-wide brand, for industries that declare none. */
export const DEFAULT_BRANDING: ResolvedBranding = { appName: brand.name };

const MAX_APP_NAME_LENGTH = 60;

export function isSafeBrandColor(value: unknown): value is string {
    return typeof value === "string" && /^#[0-9a-f]{3}([0-9a-f]{3}([0-9a-f]{2})?)?$/i.test(value);
}

/** A single leading `/`: no `//` (protocol-relative), no scheme, no backslash or control characters. */
export function isSafeLogoPath(value: unknown): value is string {
    return typeof value === "string" && /^\/(?![/\\])[^\s\\:?#"'<>]*$/.test(value) && !value.includes("//");
}

function resolveAppName(value: unknown): string {
    if (typeof value !== "string") return DEFAULT_BRANDING.appName;
    const name = value.trim();
    return name && name.length <= MAX_APP_NAME_LENGTH ? name : DEFAULT_BRANDING.appName;
}

/** The entry's branding merged per field over `DEFAULT_BRANDING`; unsafe values are dropped. */
export function resolveBranding(entry: { readonly key: string; readonly branding?: IndustryBranding } | undefined): ResolvedBranding {
    const branding = entry?.branding;
    if (!branding) return DEFAULT_BRANDING;
    return {
        appName: resolveAppName(branding.appName),
        ...(isSafeLogoPath(branding.logo) && { logo: branding.logo }),
        ...(isSafeBrandColor(branding.primaryColor) && { primaryColor: branding.primaryColor }),
    };
}
