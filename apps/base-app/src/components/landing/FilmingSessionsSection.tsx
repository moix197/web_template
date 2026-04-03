import { SectionLayout, TitleSection } from "@moix197/base-ui";
import { filmingSessionsData } from "@/data/landing";

function FilmingSessionsSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-lg">
				<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
					Filming
				</p>
				<TitleSection>{filmingSessionsData.title}</TitleSection>
				<div className="max-w-2xl mt-8">
					<p className="text-secondary text-lg mb-6">
						{filmingSessionsData.intro}
					</p>
					<p className="text-secondary/60 text-sm font-semibold uppercase tracking-widest mb-4">
						{filmingSessionsData.bulletIntro}
					</p>
					<ul className="space-y-2 mb-8 pl-4">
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
					<div className="space-y-4">
						{filmingSessionsData.paragraphs.map((p, i) => (
							<p
								key={i}
								className={
									i === 0
										? "text-secondary/80 font-medium"
										: i === filmingSessionsData.paragraphs.length - 1
											? "border-l-2 border-third pl-4 py-1 text-secondary/80 font-medium"
											: "text-secondary/70"
								}
							>
								{p}
							</p>
						))}
					</div>
				</div>
			</div>
		</SectionLayout>
	);
}

export { FilmingSessionsSection };
