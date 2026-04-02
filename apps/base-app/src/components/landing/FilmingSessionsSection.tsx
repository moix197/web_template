import { SectionLayout, TitleSection } from "@moix197/base-ui";
import { filmingSessionsData } from "@/data/landing";

function FilmingSessionsSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-md">
				<div className="text-center mb-8">
					<TitleSection>{filmingSessionsData.title}</TitleSection>
				</div>
				<p className="text-secondary/70 text-lg mb-4">
					{filmingSessionsData.intro}
				</p>
				<p className="text-secondary/70 mb-4">
					{filmingSessionsData.bulletIntro}
				</p>
				<ul className="space-y-2 mb-6 pl-4">
					{filmingSessionsData.bullets.map((item, i) => (
						<li
							key={i}
							className="text-secondary/70 flex items-start gap-2"
						>
							<span className="text-third mt-1.5 text-xs">&#9679;</span>
							<span>{item}</span>
						</li>
					))}
				</ul>
				<div className="space-y-3">
					{filmingSessionsData.paragraphs.map((p, i) => (
						<p key={i} className="text-secondary/70">
							{p}
						</p>
					))}
				</div>
			</div>
		</SectionLayout>
	);
}

export { FilmingSessionsSection };
