import { SectionLayout, TitleSection, SolidButton } from "@moix197/base-ui";
import { manageProjectsData } from "@/data/landing";

function ManageProjectsSection() {
	return (
		<SectionLayout className="!bg-fourth" dividers={null}>
			<div className="w-full max-w-screen-lg">
				<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
					Project Management
				</p>
				<TitleSection>{manageProjectsData.title}</TitleSection>
				<div className="grid grid-cols-1 md:grid-cols-2 gap-12 items-start mt-8">
					<div>
						<p className="text-secondary text-lg mb-6">
							{manageProjectsData.intro}
						</p>
						<p className="border-l-2 border-third pl-4 py-1 text-secondary/80 font-medium mb-8">
							{manageProjectsData.outro}
						</p>
						<SolidButton href={manageProjectsData.cta.href}>
							{manageProjectsData.cta.text}
						</SolidButton>
					</div>
					<div className="bg-primary rounded-lg p-6 border border-fourth/60">
						<p className="text-secondary/60 text-sm font-semibold uppercase tracking-widest mb-4">
							{manageProjectsData.bulletIntro}
						</p>
						<ul className="space-y-3 pl-4">
							{manageProjectsData.bullets.map((item, i) => (
								<li
									key={i}
									className="text-secondary/70 flex items-start gap-2"
								>
									<span className="text-third mt-1.5 text-xs">
										&#9679;
									</span>
									<span>{item}</span>
								</li>
							))}
						</ul>
					</div>
				</div>
			</div>
		</SectionLayout>
	);
}

export { ManageProjectsSection };
