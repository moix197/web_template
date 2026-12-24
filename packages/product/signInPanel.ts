import type { ProductSignInPanel } from "@moix197/helpers";
import { featuresData, heroData } from "./landing";

/** The text next to the sign-in form; today the same as on the landing page. */
export const signInPanel: ProductSignInPanel = {
	title: heroData.title,
	subtitle: heroData.subtitle,
	features: featuresData.features,
};
