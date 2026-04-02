import { HeroSection } from "@/components/landing/HeroSection";
import { GenericToolsSection } from "@/components/landing/GenericToolsSection";
import { WorkflowSection } from "@/components/landing/WorkflowSection";
import { ManageProjectsSection } from "@/components/landing/ManageProjectsSection";
import { FilmingSessionsSection } from "@/components/landing/FilmingSessionsSection";
import { ProductionEditingSection } from "@/components/landing/ProductionEditingSection";
import { TeamRolesSection } from "@/components/landing/TeamRolesSection";
import { ExpensesSection } from "@/components/landing/ExpensesSection";
import { SystemDesignedSection } from "@/components/landing/SystemDesignedSection";
import { FinalCtaSection } from "@/components/landing/FinalCtaSection";
import { FAQSection } from "@/components/landing/FAQSection";

export default function Home() {
	return (
		<main>
			<HeroSection />
			<GenericToolsSection />
			<WorkflowSection />
			<ManageProjectsSection />
			<FilmingSessionsSection />
			<ProductionEditingSection />
			<TeamRolesSection />
			<ExpensesSection />
			<SystemDesignedSection />
			<FinalCtaSection />
			<FAQSection />
		</main>
	);
}
