import { SectionLayout, SolidButton } from "@moix197/base-ui";
import { workflowData, statsData } from "@/data/landing";

function WorkflowSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-lg" id="workflow">
				<div className="text-center mb-10">
					<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
						How It Works
					</p>
					<h2 className="text-3xl md:text-4xl uppercase font-bold text-secondary">
						{workflowData.title}
					</h2>
					<p className="text-secondary/70 text-lg mt-4 max-w-2xl mx-auto">
						{workflowData.intro}
					</p>
				</div>

				{/* Stats row */}
				<div className="grid grid-cols-1 sm:grid-cols-3 gap-8 mb-8 text-center">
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

				{/* Bridge label connecting stats to steps */}
				<p className="text-secondary/60 text-sm font-semibold uppercase tracking-widest text-center mb-8">
					Your production workflow
				</p>

				{/* Step visualization — vertical timeline on mobile, horizontal timeline on desktop */}

				{/* Mobile: vertical timeline with left accent bar */}
				<div className="flex flex-col md:hidden mb-10 pl-4">
					{workflowData.steps.map((step, i) => (
						<div key={i} className="flex items-stretch gap-4">
							{/* Left: number + connecting line */}
							<div className="flex flex-col items-center flex-shrink-0">
								<div className="flex items-center justify-center w-9 h-9 rounded-full bg-third text-white font-bold text-sm z-10 flex-shrink-0">
									{i + 1}
								</div>
								{i < workflowData.steps.length - 1 && (
									<div className="w-px flex-1 bg-third/30 my-1" />
								)}
							</div>
							{/* Right: step label */}
							<div className={`pb-6 ${i === workflowData.steps.length - 1 ? "pb-0" : ""}`}>
								<div className="flex items-center h-9">
									<span className="text-secondary font-semibold text-base leading-tight">
										{step}
									</span>
								</div>
							</div>
						</div>
					))}
				</div>

				{/* Desktop: horizontal timeline with connecting line through circles */}
				<div className="hidden md:block mb-10">
					{/* Outer container that positions the line and nodes together */}
					<div className="relative flex items-start justify-between px-6">
						{/* Horizontal connecting line — sits at the vertical center of the circles */}
						{/* Circle height = h-10 = 40px, line is 2px, so top offset = (40/2 - 1) = 19px */}
						<div
							className="absolute left-6 right-6 top-[19px] h-0.5 bg-third/30"
							aria-hidden="true"
						/>

						{/* Steps — each step is a column: circle on top, label below */}
						{workflowData.steps.map((step, i) => (
							<div
								key={i}
								className="relative flex flex-col items-center gap-3 flex-1"
								style={{ minWidth: 0 }}
							>
								{/* Numbered circle */}
								<div className="relative flex items-center justify-center w-10 h-10 rounded-full bg-third text-white font-bold text-sm z-10 ring-4 ring-offset-0 ring-third/20 flex-shrink-0">
									{i + 1}
								</div>

								{/* Step label — truncated on smaller screens, wraps on larger */}
								<span className="text-secondary font-semibold text-xs lg:text-sm text-center leading-snug px-1 w-full">
									{step}
								</span>
							</div>
						))}
					</div>
				</div>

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
