import { SectionLayout, TitleSection, SolidButton } from "@moix197/base-ui";
import { genericToolsData } from "@/data/landing";

function GenericToolsSection() {
	return (
		<SectionLayout className="bg-fourth/30" dividers={null}>
			<div className="w-full max-w-screen-md" id="features">
				<div className="text-center mb-8">
					<TitleSection>{genericToolsData.title}</TitleSection>
				</div>
				<p className="text-secondary/70 text-lg mb-4">
					{genericToolsData.intro}
				</p>
				<ul className="space-y-2 mb-6 pl-4">
					{genericToolsData.bullets.map((item, i) => (
						<li
							key={i}
							className="text-secondary/70 flex items-start gap-2"
						>
							<span className="text-third mt-1.5 text-xs">&#9679;</span>
							<span>{item}</span>
						</li>
					))}
				</ul>
				<div className="space-y-3 mb-8">
					{genericToolsData.paragraphs.map((p, i) => (
						<p key={i} className="text-secondary/70">
							{p}
						</p>
					))}
				</div>
				<div className="flex justify-center">
					<SolidButton href={genericToolsData.cta.href}>
						{genericToolsData.cta.text}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}

export { GenericToolsSection };
