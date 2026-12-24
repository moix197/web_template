import { brand as product } from "./brand";

export const brand = { name: product.name, href: "/" };

/** Menu of the public pages, by language. */
export const navItems = {
	en: [
		{ name: "How it works", href: "#steps" },
		{ name: "What is included", href: "#features" },
	],
	es: [
		{ name: "Cómo funciona", href: "#steps" },
		{ name: "Qué incluye", href: "#features" },
	],
};
