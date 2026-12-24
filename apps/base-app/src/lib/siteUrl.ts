import { isAbsoluteHttpUrl } from "@moix197/helpers";

const SITE_URL_NAMES = ["NEXT_PUBLIC_APP_URL", "BASE_URL", "NEXTAUTH_URL"] as const;

/**
 * Public origin of this deployment for sitemap, robots and canonical links, or
 * undefined when none is configured: callers then leave the link out instead of
 * pointing search engines at a wrong site.
 */
export function getSiteUrl(env: Readonly<Record<string, string | undefined>> = process.env): string | undefined {
    const url = SITE_URL_NAMES.map((name) => env[name]?.trim() ?? "").find(isAbsoluteHttpUrl);
    return url ? new URL(url).origin : undefined;
}
