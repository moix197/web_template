import { headers } from "next/headers";
import { resolveInitialLocale } from "@moix197/i18n/server";

/** The language of the visitor's browser, among the ones these pages are written in. */
export async function visitorLanguage(): Promise<"en" | "es"> {
	const locale = resolveInitialLocale((await headers()).get("accept-language"));
	return locale === "es" ? "es" : "en";
}
