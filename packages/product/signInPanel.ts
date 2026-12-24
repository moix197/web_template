import type { ProductSignInPanel } from "@moix197/helpers";
import { landing } from "./landing";

/** The text next to the sign-in form, the same as on the landing page. */
export const signInPanel: ProductSignInPanel = {
	title: { en: landing.en.title, es: landing.es.title },
	subtitle: { en: landing.en.subtitle, es: landing.es.subtitle },
	features: landing.en.features.map((feature, index) => ({
		icon: feature.icon,
		title: { en: feature.title, es: landing.es.features[index]?.title ?? feature.title },
		description: { en: feature.description, es: landing.es.features[index]?.description ?? feature.description },
	})),
};
