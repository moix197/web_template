import type { Metadata } from "next";
import { brand } from "@moix197/product";
import { landing } from "@moix197/product/landing";
import { getSiteUrl } from "@/lib/siteUrl";
import { Features } from "./_landing/Features";
import { Hero } from "./_landing/Hero";
import { Steps } from "./_landing/Steps";
import { visitorLanguage } from "./visitorLanguage";

export async function generateMetadata(): Promise<Metadata> {
	const { title, subtitle } = landing[await visitorLanguage()];
	const siteUrl = getSiteUrl();
	return {
		title: `${brand.name}: ${title}`,
		description: subtitle,
		openGraph: { title: brand.name, description: title, type: "website" },
		...(siteUrl ? { alternates: { canonical: siteUrl } } : {}),
	};
}

export default async function Home() {
	const texts = landing[await visitorLanguage()];
	return (
		<main>
			<Hero title={texts.title} subtitle={texts.subtitle} start={texts.start} />
			<Steps title={texts.stepsTitle} steps={texts.steps} />
			<Features title={texts.featuresTitle} features={texts.features} />
		</main>
	);
}
