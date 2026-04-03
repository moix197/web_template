import type { Metadata } from "next";
import { HeroSection } from "@/components/landing/HeroSection";
import { ProblemSection } from "@/components/landing/GenericToolsSection";
import { WorkflowSection } from "@/components/landing/WorkflowSection";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { TeamRolesSection } from "@/components/landing/TeamRolesSection";
import { FinalCtaSection } from "@/components/landing/FinalCtaSection";
import { FAQSection } from "@/components/landing/FAQSection";

export const metadata: Metadata = {
	title: "Timioo — Project Management for Wedding Videographers",
	description:
		"Organize clients, filming sessions, production tasks, and editing deliverables in one structured workflow designed for wedding filmmakers. Try free for 30 days.",
	openGraph: {
		title: "Timioo — Project Management for Wedding Videographers",
		description:
			"One structured workflow for your clients, filming sessions, tasks, and deliverables. Built specifically for wedding video production teams.",
		type: "website",
	},
};

export default function Home() {
	return (
		<main>
			<HeroSection />
			<ProblemSection />
			<WorkflowSection />
			<FeaturesSection />
			<TeamRolesSection />
			<FinalCtaSection />
			<FAQSection />
		</main>
	);
}
