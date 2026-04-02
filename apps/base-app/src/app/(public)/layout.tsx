import { PublicNavbar, Footer } from "@moix197/base-ui";
import { brand, landingNavItems } from "@/data/nav";
import { socials, legal } from "@/data/general";

export default function PublicLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<>
			<PublicNavbar
				brand={brand}
				navItems={landingNavItems}
				ctaButton={{ text: "Start Free Trial", href: "/login" }}
			/>
			{children}
			<Footer brand={brand} socials={socials} legal={legal} />
		</>
	);
}
