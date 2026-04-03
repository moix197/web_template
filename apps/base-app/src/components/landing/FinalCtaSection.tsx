import { SectionLayout, SolidButton } from "@moix197/base-ui";
import { finalCtaData } from "@/data/landing";

function FinalCtaSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-md text-center">
				<h2 className="text-3xl md:text-4xl uppercase font-bold text-secondary mb-4">
					{finalCtaData.title}
				</h2>
				<p className="text-secondary/70 text-lg mb-8">
					{finalCtaData.description}
				</p>
				<div className="flex flex-col items-center gap-2">
					<SolidButton href={finalCtaData.cta.href}>
						{finalCtaData.cta.text}
					</SolidButton>
					<span className="text-xs text-secondary/50">
						{finalCtaData.ctaNote}
					</span>
				</div>
			</div>
		</SectionLayout>
	);
}

export { FinalCtaSection };
