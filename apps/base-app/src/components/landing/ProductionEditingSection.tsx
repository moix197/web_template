import { SectionLayout, TitleSection, SolidButton } from "@moix197/base-ui";
import { productionEditingData } from "@/data/landing";

function ProductionEditingSection() {
	return (
		<SectionLayout className="!bg-fourth" dividers={null}>
			<div className="w-full max-w-screen-lg">
				<div className="text-center mb-8">
					<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
						Post-Production
					</p>
					<TitleSection>
						{productionEditingData.title}
					</TitleSection>
				</div>
				<p className="text-secondary text-lg mb-10 text-center max-w-2xl mx-auto">
					{productionEditingData.intro}
				</p>

				<div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
					{/* Production Tasks */}
					<div className="bg-primary rounded-lg p-6 border border-fourth/60">
						<h3 className="text-secondary font-bold text-lg mb-3">
							{productionEditingData.production.title}
						</h3>
						<p className="text-secondary/70">
							{productionEditingData.production.description}
						</p>
					</div>

					{/* Editing Tasks */}
					<div className="bg-primary rounded-lg p-6 border border-fourth/60">
						<h3 className="text-secondary font-bold text-lg mb-3">
							{productionEditingData.editing.title}
						</h3>
						<p className="text-secondary/70 mb-4">
							{productionEditingData.editing.description}
						</p>
						<p className="text-secondary/60 text-sm font-semibold uppercase tracking-widest mb-3">
							Examples include:
						</p>
						<ul className="space-y-1 pl-4 mb-4">
							{productionEditingData.editing.examples.map(
								(item, i) => (
									<li
										key={i}
										className="text-secondary/70 flex items-start gap-2"
									>
										<span className="text-third mt-1.5 text-xs">
											&#9679;
										</span>
										<span>{item}</span>
									</li>
								),
							)}
						</ul>
						<p className="text-secondary/60">
							{productionEditingData.editing.outro}
						</p>
					</div>
				</div>

				<div className="flex justify-center">
					<SolidButton href={productionEditingData.cta.href}>
						{productionEditingData.cta.text}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}

export { ProductionEditingSection };
