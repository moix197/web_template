import { SectionLayout, TitleSection } from "@moix197/base-ui";
import { expensesData } from "@/data/landing";

function ExpensesSection() {
	return (
		<SectionLayout className="!bg-fourth" dividers={null}>
			<div className="w-full max-w-screen-lg">
				<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
					Financials
				</p>
				<TitleSection>{expensesData.title}</TitleSection>
				<div className="max-w-2xl mt-8 space-y-4">
					{expensesData.paragraphs.map((p, i) => (
						<p
							key={i}
							className={
								i === expensesData.paragraphs.length - 1
									? "border-l-2 border-third pl-4 py-1 text-secondary/80 font-medium"
									: i === 0
										? "text-secondary text-lg"
										: "text-secondary/70"
							}
						>
							{p}
						</p>
					))}
				</div>
			</div>
		</SectionLayout>
	);
}

export { ExpensesSection };
