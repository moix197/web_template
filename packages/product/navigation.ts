import { brand as product } from "./brand";

const styles = {
	bg: "bg-primary border-b border-secondary",
	text: "text-secondary hover:!text-gray-400 p-2",
};

const brand = {
	name: product.name.toUpperCase(),
	href: "/",
	src: "asdas",
	alt: "Brand Logo",
};

const landingNavItems = [
	{ name: "How It Works", href: "#workflow" },
	{ name: "Features", href: "#features" },
	{ name: "Team", href: "#team" },
	{ name: "FAQ", href: "#faq" },
];

const navItems = [
	{ name: "home", href: "/" },
	{ name: "prices", href: "/prices" },
	{ name: "our work", href: "/work" },
	{ name: "faq", href: "/faq" },
	{ name: "contact", href: "/contact" },
];

const socials = [
	{ name: "facebook", href: "#" },
	{ name: "instagram", href: "#" },
	{ name: "whatsapp", href: "#" },
];

const legal = { text: "made by us", year: 2025, href: "#" };

export { brand, socials, legal, styles, navItems, landingNavItems };
