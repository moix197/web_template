import { SectionLayout } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { heroData } from "@/data/landing";

function HeroSection() {
	return (
		<SectionLayout className="min-h-[calc(80vh-45px)] md:min-h-[calc(80vh-52px)] mt-[45px] md:mt-[52px] items-center">
			<div className="w-full max-w-screen-md text-center flex flex-col items-center gap-6">
				<h1 className="text-4xl md:text-5xl font-bold text-secondary leading-tight">
					{heroData.title}
				</h1>
				<p className="text-lg text-secondary/70 leading-relaxed max-w-2xl">
					{heroData.subtitle}
				</p>
				<div className="flex flex-col sm:flex-row items-center gap-2 text-secondary/60 text-sm">
					{heroData.highlights.map((h, i) => (
						<span key={i} className="flex items-center gap-2">
							{i > 0 && (
								<span className="hidden sm:inline text-third">
									/
								</span>
							)}
							<span>{h}</span>
						</span>
					))}
				</div>
				<div className="mt-4 flex flex-col items-center gap-2">
					<SolidButton href={heroData.cta.href}>
						{heroData.cta.text}
					</SolidButton>
					<span className="text-xs text-secondary/50">
						{heroData.ctaNote}
					</span>
				</div>
			</div>
		</SectionLayout>
	);
}

export { HeroSection };
