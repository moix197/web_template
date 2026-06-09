import { type Locale } from "../context";
import { SUPPORTED_LOCALES } from "../supportedLocales";

export { runWithLocale, getRequestLocale, setRequestLocale } from "./als";
export { parseAcceptLanguage } from "./parseAcceptLanguage";
export { resolveInitialLocale } from "./resolveInitialLocale";
export { serverT } from "./serverT";

/** Minimal shape required to resolve a tenant's language. */
interface TenantLanguageSource {
    language?: string | null;
}

/**
 * Resolves the language for outbound emails and notifications from the tenant
 * record. Tenant language ALWAYS takes precedence. Do NOT call
 * resolveLocaleFromPreference() for outbound — that helper is for UI rendering
 * only.
 *
 * Returns the stored `tenant.language` when it is a supported locale, else
 * falls back to `"en"`.
 */
export function resolveTenantLanguage(tenant: TenantLanguageSource | null | undefined): Locale {
    const language = tenant?.language;
    if (language && SUPPORTED_LOCALES.includes(language)) {
        return language as Locale;
    }
    return "en";
}
