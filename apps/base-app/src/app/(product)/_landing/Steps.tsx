import { SectionLayout } from "@moix197/base-ui";

export function Steps({ title, steps }: { title: string; steps: readonly string[] }) {
	return (
		<SectionLayout className="!bg-fourth/50 !py-16">
			<div id="steps" className="w-full max-w-screen-lg scroll-mt-24">
				<h2 className="text-3xl font-bold text-secondary text-center mb-10">{title}</h2>
				<ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
					{steps.map((step, index) => (
						<li key={step} className="flex items-center gap-4 rounded-lg bg-primary p-6">
							<span className="text-3xl font-bold text-third">{index + 1}</span>
							<span className="text-secondary">{step}</span>
						</li>
					))}
				</ol>
			</div>
		</SectionLayout>
	);
}
