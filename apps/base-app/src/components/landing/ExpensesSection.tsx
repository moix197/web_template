import { SectionLayout, TitleSection } from "@moix197/base-ui";
import { expensesData } from "@/data/landing";

function ExpensesSection() {
	return (
		<SectionLayout className="bg-fourth/30" dividers={null}>
			<div className="w-full max-w-screen-md">
				<div className="text-center mb-8">
					<TitleSection>{expensesData.title}</TitleSection>
				</div>
				<div className="space-y-3">
					{expensesData.paragraphs.map((p, i) => (
						<p key={i} className="text-secondary/70 text-lg">
							{p}
						</p>
					))}
				</div>
			</div>
		</SectionLayout>
	);
}

export { ExpensesSection };
