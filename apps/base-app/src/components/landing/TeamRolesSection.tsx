import { SectionLayout, TitleSection } from "@moix197/base-ui";
import { teamRolesData } from "@/data/landing";

function TeamRolesSection() {
	return (
		<SectionLayout dividers={null}>
			<div className="w-full max-w-screen-md" id="team">
				<div className="text-center mb-8">
					<TitleSection>{teamRolesData.title}</TitleSection>
				</div>
				<p className="text-secondary/70 text-lg mb-8">
					{teamRolesData.intro}
				</p>
				<p className="text-secondary/70 mb-6 font-medium">
					{teamRolesData.rolesIntro}
				</p>

				<div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
					{teamRolesData.roles.map((role, i) => (
						<div
							key={i}
							className="bg-fourth/50 rounded-lg p-6 text-center"
						>
							<h3 className="text-third font-bold text-lg mb-2">
								{role.title}
							</h3>
							<p className="text-secondary/70 text-sm">
								{role.description}
							</p>
						</div>
					))}
				</div>

				<p className="text-secondary/70 text-center">
					{teamRolesData.outro}
				</p>
			</div>
		</SectionLayout>
	);
}

export { TeamRolesSection };
