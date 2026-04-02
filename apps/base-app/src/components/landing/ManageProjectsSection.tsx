import { SectionLayout, TitleSection, SolidButton } from "@moix197/base-ui";
import { manageProjectsData } from "@/data/landing";

function ManageProjectsSection() {
	return (
		<SectionLayout className="bg-fourth/30" dividers={null}>
			<div className="w-full max-w-screen-md">
				<div className="text-center mb-8">
					<TitleSection>{manageProjectsData.title}</TitleSection>
				</div>
				<p className="text-secondary/70 text-lg mb-4">
					{manageProjectsData.intro}
				</p>
				<p className="text-secondary/70 mb-4 font-medium">
					{manageProjectsData.bulletIntro}
				</p>
				<ul className="space-y-2 mb-6 pl-4">
					{manageProjectsData.bullets.map((item, i) => (
						<li
							key={i}
							className="text-secondary/70 flex items-start gap-2"
						>
							<span className="text-third mt-1.5 text-xs">&#9679;</span>
							<span>{item}</span>
						</li>
					))}
				</ul>
				<p className="text-secondary/70 font-medium mb-8">
					{manageProjectsData.outro}
				</p>
				<div className="flex justify-center">
					<SolidButton href={manageProjectsData.cta.href}>
						{manageProjectsData.cta.text}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}

export { ManageProjectsSection };
