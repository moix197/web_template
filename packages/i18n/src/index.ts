export { translateString } from "./t";
export type { TranslatableString } from "./types";
export {
    getLocaleFromStorage,
    saveLocaleToStorage,
    detectLocale,
} from "./storage";
export { validationMessages } from "./validationMessages";
export { LocaleContext, useLocale } from "./context";
export type { Locale } from "./context";
export { LocaleProvider } from "./LocaleProvider";
export { SUPPORTED_LOCALES } from "./supportedLocales";
export { isLocaleObject } from "./isLocaleObject";
export { resolveConfigLocales } from "./resolveConfigLocales";
export { uiStrings } from "./uiStrings";
export type { LocaleValue } from "./uiStrings";
export { interpolate } from "./interpolate";
export { resolveLocaleFromPreference } from "./resolveLocaleFromPreference";
