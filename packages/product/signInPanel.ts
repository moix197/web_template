import type { ProductSignInPanel } from "@moix197/helpers";
import { landing } from "./landing";

/** The text next to the sign-in form, the same as on the landing page. Core shows it in one language. */
export const signInPanel: ProductSignInPanel = {
	title: landing.en.title,
	subtitle: landing.en.subtitle,
	features: landing.en.features,
};
