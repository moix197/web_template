import { SectionLayout, SolidButton } from "@moix197/base-ui";
import { workflowData, statsData } from "@moix197/product/landing";

function WorkflowSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-lg scroll-mt-16" id="workflow">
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
				<div className="grid grid-cols-1 sm:grid-cols-3 gap-8 mb-10 text-center">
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

				<div className="flex justify-center">
					<SolidButton href={workflowData.cta.href} className="!text-base !px-8 !py-3 !bg-third-dark hover:!bg-third-darker rounded-lg font-semibold tracking-wide shadow-md hover:shadow-lg transition-all">
						{workflowData.cta.text}
					</SolidButton>
				</div>
			</div>
		</SectionLayout>
	);
}

function TimelineSection() {
	const { setup, project } = workflowData;

	return (
		<SectionLayout className="!bg-fourth" dividers={null}>
			<div className="w-full max-w-screen-lg">
				{/* Title block */}
				<div className="text-center mb-10">
					<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
						From Contact to Delivery
					</p>
					<h2 className="text-3xl md:text-4xl uppercase font-bold text-secondary">
						Your Production Workflow
					</h2>
				</div>

				{/* ── MOBILE LAYOUT ─────────────────────────────────────────── */}
				<div className="flex flex-col items-center md:hidden">
					{/* Phase 1 — compact vertical list */}
					<div className="mb-8">
						<p className="text-secondary/50 text-xs font-semibold uppercase tracking-widest mb-3">
							{setup.label}
						</p>
						<div className="flex flex-col w-fit mx-auto">
							{setup.steps.map((step, i) => (
								<div key={i} className="flex items-stretch gap-3">
									<div className="flex flex-col items-center flex-shrink-0">
										<div className="flex items-center justify-center w-7 h-7 rounded-full bg-secondary/15 border border-secondary/20 text-secondary/50 font-semibold text-xs z-10 flex-shrink-0">
											{i + 1}
										</div>
										{i < setup.steps.length - 1 && (
											<div className="w-px flex-1 bg-secondary/15 my-1" />
										)}
									</div>
									<div className={`${i === setup.steps.length - 1 ? "pb-0" : "pb-4"}`}>
										<div className="flex items-center h-7">
											<span className="text-secondary/60 text-sm leading-tight">
												{step}
											</span>
										</div>
									</div>
								</div>
							))}
						</div>
					</div>

					{/* Mobile separator */}
					<div className="flex items-center gap-3 my-8 w-full">
						<div className="flex-1 border-t border-dashed border-third/30" />
						<span className="text-third/60 text-xs font-semibold uppercase tracking-wider whitespace-nowrap">
							Then for every project
						</span>
						<div className="flex-1 border-t border-dashed border-third/30" />
					</div>

					{/* Phase 2 — prominent vertical timeline */}
					<div className="mb-2">
						<div className="flex flex-col w-fit mx-auto">
							{project.steps.map((step, i) => (
								<div key={i} className="flex items-stretch gap-4">
									<div className="flex flex-col items-center flex-shrink-0">
										<div className="flex items-center justify-center w-9 h-9 rounded-full bg-third text-white font-bold text-sm z-10 ring-4 ring-third/20 flex-shrink-0">
											{i + 1}
										</div>
										{i < project.steps.length - 1 && (
											<div className="w-px flex-1 bg-third/30 my-1" />
										)}
									</div>
									<div className={`${i === project.steps.length - 1 ? "pb-0" : "pb-5"}`}>
										<div className="flex items-center h-9">
											<span className="text-secondary font-semibold text-base leading-tight">
												{step}
											</span>
										</div>
									</div>
								</div>
							))}
						</div>
					</div>
				</div>

				{/* ── DESKTOP LAYOUT ────────────────────────────────────────── */}
				<div className="hidden md:block">
					{/* Phase 1 — compact horizontal pill row */}
					<div className="mb-10">
						<p className="text-secondary/50 text-xs font-semibold uppercase tracking-widest mb-4 text-center">
							{setup.label}
						</p>
						<div className="flex items-center justify-center gap-3">
							{setup.steps.map((step, i) => (
								<div key={i} className="flex items-center gap-3">
									<div className="flex items-center gap-2 px-4 py-2 rounded-full border border-secondary/20 bg-secondary/5">
										<span className="flex items-center justify-center w-5 h-5 rounded-full bg-secondary/15 text-secondary/50 font-semibold text-xs flex-shrink-0">
											{i + 1}
										</span>
										<span className="text-secondary/60 text-sm whitespace-nowrap">
											{step}
										</span>
									</div>
									{i < setup.steps.length - 1 && (
										<div className="w-4 h-px bg-secondary/20 flex-shrink-0" />
									)}
								</div>
							))}
						</div>
					</div>

					{/* Desktop separator */}
					<div className="flex items-center gap-4 my-10 px-6">
						<div className="flex-1 border-t border-dashed border-third/30" />
						<span className="text-third/70 text-xs font-semibold uppercase tracking-wider whitespace-nowrap px-2">
							Then for every project
						</span>
						<div className="flex-1 border-t border-dashed border-third/30" />
					</div>

					{/* Phase 2 — prominent horizontal timeline */}
					<div>
						<div className="relative flex items-start justify-between px-6">
							<div
								className="absolute left-6 right-6 top-[19px] h-0.5 bg-third/30"
								aria-hidden="true"
							/>
							{project.steps.map((step, i) => (
								<div
									key={i}
									className="relative flex flex-col items-center gap-3 flex-1"
									style={{ minWidth: 0 }}
								>
									<div className="relative flex items-center justify-center w-10 h-10 rounded-full bg-third text-white font-bold text-sm z-10 ring-4 ring-offset-0 ring-third/20 flex-shrink-0">
										{i + 1}
									</div>
									<span className="text-secondary font-semibold text-xs lg:text-sm text-center leading-snug px-1 w-full">
										{step}
									</span>
								</div>
							))}
						</div>
					</div>
				</div>
			</div>
		</SectionLayout>
	);
}

export { WorkflowSection, TimelineSection };
