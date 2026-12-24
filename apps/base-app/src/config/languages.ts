/**
 * Core's languages plus the product's. Loading this file registers them, and the
 * browser, pages and API routes each load their own copy of the texts, so
 * whatever shows or picks a language must reach this import (checked by
 * `productLanguages.test.ts`).
 */
import { registerLanguages, SUPPORTED_LOCALES } from "@moix197/i18n";
import { settings } from "@moix197/product";

const languages = settings.languages ?? {};

try {
    registerLanguages(languages);
} catch (error) {
    throw new Error(`packages/product/settings.ts, languages: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
}

const CORE_NAMES: Readonly<Record<string, string>> = { en: "English", es: "Español" };

/** The language's name in that language. */
export function languageName(code: string): string {
    return CORE_NAMES[code] ?? languages[code]?.name ?? code;
}

export { SUPPORTED_LOCALES };
