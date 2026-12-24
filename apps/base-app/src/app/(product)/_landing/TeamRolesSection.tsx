import { SectionLayout } from "@moix197/base-ui";
import { teamRolesData } from "@moix197/product/landing";

function TeamRolesSection() {
	return (
		<SectionLayout className="!bg-fourth" dividers={null}>
			<div className="w-full max-w-screen-lg scroll-mt-16" id="team">
				<div className="text-center mb-10">
					<p className="text-third text-xs font-semibold uppercase tracking-widest mb-3">
						Your Team
					</p>
					<h2 className="text-3xl md:text-4xl uppercase font-bold text-secondary">
						{teamRolesData.title}
					</h2>
					<p className="text-secondary/70 text-lg mt-4 max-w-2xl mx-auto">
						{teamRolesData.intro}
					</p>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
					{teamRolesData.roles.map((role, i) => (
						<div
							key={i}
							className="bg-primary rounded-lg p-6 text-center border border-fourth/60"
						>
							<role.icon className="text-third text-3xl mx-auto mb-3" />
							<h3 className="text-secondary font-bold text-lg mb-2">
								{role.title}
							</h3>
							<p className="text-secondary/60 text-sm">
								{role.description}
							</p>
						</div>
					))}
				</div>
				<p className="text-secondary/50 text-sm text-center mt-6">
					+ other additional roles
				</p>
			</div>
		</SectionLayout>
	);
}

export { TeamRolesSection };
