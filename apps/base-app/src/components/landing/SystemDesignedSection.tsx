import { SectionLayout, TitleSection } from "@moix197/base-ui";
import { systemDesignedData } from "@/data/landing";

function SystemDesignedSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-md">
				<div className="text-center mb-8">
					<TitleSection>{systemDesignedData.title}</TitleSection>
				</div>
				<p className="text-secondary/70 text-lg mb-4">
					{systemDesignedData.intro}
				</p>
				<p className="text-secondary/70 mb-4 font-medium">
					{systemDesignedData.bulletIntro}
				</p>
				<ul className="space-y-2 mb-6 pl-4">
					{systemDesignedData.bullets.map((item, i) => (
						<li
							key={i}
							className="text-secondary/70 flex items-start gap-2"
						>
							<span className="text-third mt-1.5 text-xs">&#9679;</span>
							<span>{item}</span>
						</li>
					))}
				</ul>
				<p className="text-secondary/70 font-medium">
					{systemDesignedData.outro}
				</p>
			</div>
		</SectionLayout>
	);
}

export { SystemDesignedSection };
