import { SectionLayout, SolidButton } from "@moix197/base-ui";
import { finalCtaData } from "@moix197/product/landing";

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
					<SolidButton href={finalCtaData.cta.href} className="!text-base !px-8 !py-3 !bg-third-dark hover:!bg-third-darker rounded-lg font-semibold tracking-wide shadow-md hover:shadow-lg transition-all">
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
