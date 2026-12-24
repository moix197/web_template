import { SectionLayout, SolidButton } from "@moix197/base-ui";
import { problemData } from "@moix197/product/landing";

function ProblemSection() {
	return (
		<SectionLayout className="!bg-fourth" dividers={null}>
			<div className="w-full max-w-screen-lg">
				<div className="text-center mb-10">
					<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
						The Problem
					</p>
					<h2 className="text-3xl md:text-4xl uppercase font-bold text-secondary">
						{problemData.title}
					</h2>
					<p className="text-secondary/70 text-lg mt-4 max-w-2xl mx-auto">
						{problemData.intro}
					</p>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-10">
					{problemData.stats.map((stat, i) => (
						<div
							key={i}
							className="bg-primary rounded-lg p-6 text-center border border-fourth/60"
						>
							<stat.icon className="text-third text-2xl mx-auto mb-3" />
							<p className="text-3xl font-bold text-secondary mb-1">
								{stat.number}
							</p>
							<p className="text-secondary/60 text-sm">
								{stat.label}
							</p>
						</div>
					))}
				</div>

				<div className="text-center">
					<p className="text-secondary/80 font-medium mb-6 max-w-2xl mx-auto">
						{problemData.closer}
					</p>
					<SolidButton href={problemData.cta.href} className="!text-base !px-8 !py-3 !bg-third-dark hover:!bg-third-darker rounded-lg font-semibold tracking-wide shadow-md hover:shadow-lg transition-all">
						{problemData.cta.text}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}

export { ProblemSection };
