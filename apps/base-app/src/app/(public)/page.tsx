import type { Metadata } from "next";
import { HeroSection } from "@/components/landing/HeroSection";
import { ProblemSection } from "@/components/landing/GenericToolsSection";
import { WorkflowSection, TimelineSection } from "@/components/landing/WorkflowSection";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { TeamRolesSection } from "@/components/landing/TeamRolesSection";
import { FinalCtaSection } from "@/components/landing/FinalCtaSection";
import { FAQSection } from "@/components/landing/FAQSection";
import { getSiteUrl } from "@/lib/siteUrl";

const siteUrl = getSiteUrl();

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
	twitter: {
		card: "summary_large_image",
		title: "Timioo — Project Management for Wedding Videographers",
		description:
			"One structured workflow for your clients, filming sessions, tasks, and deliverables.",
	},
	...(siteUrl ? { alternates: { canonical: siteUrl } } : {}),
};

const faqJsonLd = {
	"@context": "https://schema.org",
	"@type": "FAQPage",
	mainEntity: [
		{
			"@type": "Question",
			name: "Do I need to configure the system before using it?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "No. Timioo comes with a pre-built workflow for wedding video production. Your projects are automatically organized into steps from contact to delivery. You can start using the system immediately without building templates or configuring workflows.",
			},
		},
		{
			"@type": "Question",
			name: "How difficult is it to migrate my existing projects?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "Timioo includes migration tools and an onboarding agent that assists you during the process. Moving from spreadsheets or other tools into a structured workflow is straightforward.",
			},
		},
		{
			"@type": "Question",
			name: "Can I invite my team to work inside Timioo?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "Yes. Invite videographers, editors, assistants, and producers. Team members can be assigned to specific projects or tasks depending on their responsibilities.",
			},
		},
		{
			"@type": "Question",
			name: "Can team members see the entire project or only their tasks?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "Access depends on assignment. Members assigned to the full project see everything; those assigned to specific tasks only see their tasks. This lets studios control visibility and keep workflows organized per team member.",
			},
		},
		{
			"@type": "Question",
			name: "What information can be included in a filming session?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "Each session can include date, time, location, files, notes, and additional production details. Cinematographers can quickly access exactly what they need for each filming moment.",
			},
		},
		{
			"@type": "Question",
			name: "Does Timioo help manage editing workflows?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "Yes. Timioo separates production and post-production tasks. Editing tasks link to specific deliverables like highlight films, teasers, and full wedding films. Editors and producers can track progress across each deliverable independently.",
			},
		},
		{
			"@type": "Question",
			name: "Are there roles and permissions inside the platform?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "Yes. Team members can have roles such as Owner, Admin, Videographer, or Editor. Permissions are managed by the project admin to control access and responsibilities.",
			},
		},
		{
			"@type": "Question",
			name: "Is Timioo only for large studios?",
			acceptedAnswer: {
				"@type": "Answer",
				text: "No. Timioo was designed specifically for independent filmmakers and small production teams. Whether you work solo or with a small crew, the platform brings structure to your workflow.",
			},
		},
	],
};

export default function Home() {
	return (
		<main>
			<script
				type="application/ld+json"
				dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
			/>
			<HeroSection />
			<ProblemSection />
			<WorkflowSection />
			<TimelineSection />
			<FeaturesSection />
			<TeamRolesSection />
			<FinalCtaSection />
			<FAQSection />
		</main>
	);
}
