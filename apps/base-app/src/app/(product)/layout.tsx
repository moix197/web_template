import { Footer, PublicNavbar } from "@moix197/base-ui";
import { landing } from "@moix197/product/landing";
import { brand, navItems } from "@moix197/product/navigation";
import { visitorLanguage } from "./visitorLanguage";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
	const language = await visitorLanguage();
	return (
		<div lang={language}>
			<PublicNavbar brand={brand} navItems={navItems[language]} ctaButton={{ text: landing[language].signIn, href: "/login" }} />
			{children}
			<Footer brand={brand} />
		</div>
	);
}
