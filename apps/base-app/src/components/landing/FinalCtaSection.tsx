import { SectionLayout, TitleSection, SolidButton } from "@moix197/base-ui";
import { finalCtaData } from "@/data/landing";

function FinalCtaSection() {
	return (
		<SectionLayout className="bg-third/5" dividers={null}>
			<div className="w-full max-w-screen-md text-center">
				<div className="mb-4">
					<TitleSection>{finalCtaData.title}</TitleSection>
				</div>
				<p className="text-secondary/70 text-xl mb-2">
					{finalCtaData.subtitle}
				</p>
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
