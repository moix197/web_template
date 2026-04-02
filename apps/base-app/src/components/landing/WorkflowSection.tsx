import { SectionLayout, TitleSection, SolidButton } from "@moix197/base-ui";
import { workflowData } from "@/data/landing";

function WorkflowSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-md" id="workflow">
				<div className="text-center mb-8">
					<TitleSection>{workflowData.title}</TitleSection>
				</div>
				<p className="text-secondary/70 text-lg mb-4">
					{workflowData.intro}
				</p>
				<p className="text-secondary/70 mb-2">
					This often means spending hours configuring:
				</p>
				<ul className="space-y-2 mb-6 pl-4">
					{workflowData.configPainPoints.map((item, i) => (
						<li
							key={i}
							className="text-secondary/70 flex items-start gap-2"
						>
							<span className="text-third mt-1.5 text-xs">&#9679;</span>
							<span>{item}</span>
						</li>
					))}
				</ul>
				<p className="text-secondary/70 mb-4">{workflowData.resolution}</p>
				<p className="text-secondary/70 mb-4 font-medium">
					{workflowData.stepsIntro}
				</p>

				{/* Workflow steps visualization */}
				<div className="flex flex-col items-center gap-0 my-8">
					{workflowData.steps.map((step, i) => (
						<div key={i} className="flex flex-col items-center">
							<div className="flex items-center gap-3 bg-fourth/50 rounded-lg px-6 py-3 min-w-[250px] justify-center">
								<span className="text-third font-bold text-sm">
									{i + 1}
								</span>
								<span className="text-secondary font-medium">
									{step}
								</span>
							</div>
							{i < workflowData.steps.length - 1 && (
								<div className="w-px h-4 bg-third/40" />
							)}
						</div>
					))}
				</div>

				<p className="text-secondary/70 mb-8">{workflowData.outro}</p>
				<div className="flex justify-center">
					<SolidButton href={workflowData.cta.href}>
						{workflowData.cta.text}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}

export { WorkflowSection };
