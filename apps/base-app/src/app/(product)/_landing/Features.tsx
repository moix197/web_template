import { SectionLayout } from "@moix197/base-ui";
import type { landing } from "@moix197/product/landing";

type FeaturesProps = { title: string; features: (typeof landing)["en"]["features"] };

export function Features({ title, features }: FeaturesProps) {
	return (
		<SectionLayout className="!py-16">
			<div id="features" className="w-full max-w-screen-lg scroll-mt-24">
				<h2 className="text-3xl font-bold text-secondary text-center mb-10">{title}</h2>
				<ul className="grid grid-cols-1 sm:grid-cols-2 gap-6">
					{features.map((feature) => (
						<li key={feature.title} className="rounded-lg border border-fourth p-6">
							<feature.icon className="text-third text-2xl mb-3" />
							<h3 className="text-secondary font-bold text-lg mb-1">{feature.title}</h3>
							<p className="text-secondary/80">{feature.description}</p>
						</li>
					))}
				</ul>
			</div>
		</SectionLayout>
	);
}
