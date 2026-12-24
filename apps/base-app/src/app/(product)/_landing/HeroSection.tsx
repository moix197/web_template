import { SectionLayout } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { heroData } from "@moix197/product/landing";

function HeroSection() {
	return (
		<SectionLayout className="min-h-[calc(80vh-45px)] md:min-h-[calc(80vh-52px)] mt-[45px] md:mt-[52px] items-center !bg-third/5">
			<div className="w-full max-w-screen-md text-center flex flex-col items-center gap-6">
				<h1 className="text-4xl md:text-5xl font-bold text-secondary leading-tight">
					{heroData.title}
				</h1>
				<p className="text-lg text-secondary/70 leading-relaxed max-w-2xl">
					{heroData.subtitle}
				</p>
				<div className="flex flex-col sm:flex-row items-center gap-6 text-secondary/70 text-sm mt-2">
					{heroData.stats.map((stat, i) => (
						<div key={i} className="flex items-center gap-2">
							<stat.icon className="text-third text-base" />
							<span className="font-medium">{stat.label}</span>
						</div>
					))}
				</div>
				<div className="mt-4 flex flex-col items-center gap-2">
					<SolidButton href={heroData.cta.href} className="!text-base !px-8 !py-3 !bg-third-dark hover:!bg-third-darker rounded-lg font-semibold tracking-wide shadow-md hover:shadow-lg transition-all">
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
