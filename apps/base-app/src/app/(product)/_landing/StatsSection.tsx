import { SectionLayout } from "@moix197/base-ui";
import { statsData } from "@moix197/product/landing";

function StatsSection() {
	return (
		<SectionLayout className="!bg-fourth" dividers={null}>
			<div className="w-full max-w-screen-lg text-center">
				<p className="text-secondary/70 text-lg mb-10">
					{statsData.tagline}
				</p>
				<div className="grid grid-cols-1 sm:grid-cols-3 gap-8">
					{statsData.stats.map((stat, i) => (
						<div key={i}>
							<p className="text-4xl md:text-5xl font-bold text-third mb-2">
								{stat.number}
							</p>
							<p className="text-secondary/70 text-sm">
								{stat.label}
							</p>
						</div>
					))}
				</div>
			</div>
		</SectionLayout>
	);
}

export { StatsSection };
