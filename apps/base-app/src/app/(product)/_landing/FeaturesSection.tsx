import { SectionLayout, SolidButton } from "@moix197/base-ui";
import { featuresData } from "@moix197/product/landing";

function FeaturesSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-lg scroll-mt-16" id="features">
				<div className="text-center mb-10">
					<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
						Everything You Need
					</p>
					<h2 className="text-3xl md:text-4xl uppercase font-bold text-secondary">
						{featuresData.title}
					</h2>
					<p className="text-secondary/70 text-lg mt-4 max-w-2xl mx-auto">
						{featuresData.intro}
					</p>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 mb-10">
					{featuresData.features.map((feature, i) => (
						<div
							key={i}
							className="bg-fourth/30 rounded-lg p-6 border border-fourth/60 text-center"
						>
							<feature.icon className="text-third text-2xl mb-3 mx-auto" />
							<h3 className="text-secondary font-bold text-lg mb-2">
								{feature.title}
							</h3>
							<p className="text-secondary/60 text-sm">
								{feature.description}
							</p>
						</div>
					))}
				</div>

				<div className="flex justify-center">
					<SolidButton href={featuresData.cta.href} className="!text-base !px-8 !py-3 !bg-third-dark hover:!bg-third-darker rounded-lg font-semibold tracking-wide shadow-md hover:shadow-lg transition-all">
						{featuresData.cta.text}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}

export { FeaturesSection };
