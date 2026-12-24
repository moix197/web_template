// What this app declares in `packages/product/settings.ts`. The tests decide from
// it what to skip, never from the page: a page that lost something must fail.
import type { ProductCategoryChange, ProductIndustry, ProductSettings } from "@moix197/helpers";
import { registerLanguages } from "@moix197/i18n";
import { readSetting } from "./settings";

/** What an app can tell the tests, as the default export of `tests/product/settings.ts`. */
export interface AppTestSettings {
    /** Made-up values for the environment variables the app itself requires. */
    readonly environment?: Readonly<Record<string, string>>;
    /** Values of the fields the app made required in contacts. */
    readonly contact?: Readonly<Record<string, unknown>>;
    /** Rules the app's pages break today, with what is wrong: `{ "color-contrast": "Our green is too pale" }`. */
    readonly accessibilityGaps?: Readonly<Record<string, string>>;
}

/** What `setup/printAppSettings.ts` hands over. */
export interface DeclaredSettings {
    readonly industries: readonly Pick<ProductIndustry, "key" | "visibility" | "roles" | "features">[];
    readonly contacts?: ProductCategoryChange;
    readonly languages?: ProductSettings["languages"];
    readonly tests: AppTestSettings;
}

const { industries, contacts, languages, tests } = JSON.parse(readSetting("E2E_APP_SETTINGS")) as DeclaredSettings;

export const testSettings = tests;

// The app may replace texts, and the tests look for them.
registerLanguages(languages ?? {});

/** New workspaces are made for the first one people can choose. */
const usual = industries.find(({ visibility }) => (visibility ?? "public") === "public");

export const EXAMPLE_INDUSTRY = "services";
export const hasExampleProduct = industries.some(({ key }) => key === EXAMPLE_INDUSTRY);
/** Owner, member and viewer, not a set of the app's own (`roles: "custom"`). */
export const hasStandardRoles = (usual?.roles ?? "standard") === "standard";
/** Its workspaces buy plans of the platform and sell plans to their customers. */
export const hasPayments = usual?.features?.billing !== false && usual?.features?.payments !== false;

export const contactTexts = {
    /** In the side menu; undefined when the app took contacts out of it. */
    menu: contacts?.hideFromNav ? undefined : (contacts?.pluralName?.en ?? "Contacts"),
    name: contacts?.formFields?.create?.displayName?.label?.en ?? contacts?.fields?.displayName?.label?.en ?? "Name",
};
