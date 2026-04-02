const heroData = {
	title: "Project Management Software Built for Wedding Videographers",
	subtitle:
		"Organize your clients, filming sessions, production tasks and editing deliverables in one structured workflow designed specifically for wedding filmmakers.",
	highlights: [
		"No setup.",
		"No complicated configuration.",
		"Just a system designed for how wedding filmmakers actually work.",
	],
	cta: { text: "Start Your Free 30-Day Trial", href: "/login" },
	ctaNote: "No credit card required.",
};

const genericToolsData = {
	title: "Stop Managing Wedding Projects with Generic Tools",
	intro: "Most wedding videographers manage their projects using a mix of tools like:",
	bullets: [
		"Spreadsheets",
		"Generic task managers",
		"Note-taking apps",
		"Email threads",
		"Shared folders",
	],
	paragraphs: [
		"These tools were never designed for video production workflows.",
		"They require constant manual organization and often lead to scattered information across different platforms.",
		"Timioo replaces that complexity with a single system designed specifically for wedding videographers.",
	],
	cta: { text: "Start Organizing Your Projects", href: "/login" },
};

const workflowData = {
	title: "A Workflow Already Built for Wedding Filmmakers",
	intro: "Many project management tools require users to build their entire workflow from scratch.",
	configPainPoints: [
		"Task structures",
		"Project templates",
		"Production workflows",
		"Deliverable tracking systems",
	],
	resolution:
		"Timioo removes that complexity. The platform already includes a workflow structure designed for wedding video production.",
	stepsIntro: "Your projects are automatically organized using this structure:",
	steps: [
		"Contact",
		"Project",
		"Wedding / Event",
		"Filming Sessions",
		"Production Tasks",
		"Post-Production Tasks",
		"Delivery",
	],
	outro: "Instead of building a system yourself, Timioo gives you a workflow that is already optimized for managing wedding video projects.",
	cta: { text: "See How Timioo Organizes Your Workflow", href: "/login" },
};

const manageProjectsData = {
	title: "Manage Every Wedding Project in One Place",
	intro: "Wedding productions involve many moving parts. Clients, filming schedules, editing timelines and deliverables all need to stay organized. Timioo centralizes this information in a single workspace.",
	bulletIntro: "With Timioo you can:",
	bullets: [
		"Manage client contacts",
		"Create structured video projects",
		"Organize filming sessions",
		"Assign production tasks",
		"Track editing deliverables",
		"Record project expenses",
	],
	outro: "Everything related to your production lives inside the same system.",
	cta: { text: "Try Timioo Free for 30 Days", href: "/login" },
};

const filmingSessionsData = {
	title: "Organize Filming Sessions Clearly",
	intro: "Wedding productions rarely happen in a single moment.",
	bulletIntro: "Most weddings include multiple filming moments such as:",
	bullets: [
		"Rehearsal dinner",
		"Wedding ceremony",
		"Reception",
		"Engagement sessions",
	],
	paragraphs: [
		"Timioo allows each moment to be organized as a filming session inside the project.",
		"Each session contains the relevant information for that specific moment of production.",
		"This helps cinematographers focus only on the details they need without navigating unnecessary information.",
	],
};

const productionEditingData = {
	title: "Separate Production and Editing Workflows",
	intro: "Production and post-production require different types of organization. Generic task managers often mix everything together. Timioo separates these workflows clearly.",
	production: {
		title: "Production Tasks",
		description:
			"Production tasks organize filming responsibilities connected to filming sessions. These tasks help coordinate cinematographers and assistants during production.",
	},
	editing: {
		title: "Editing Tasks",
		description: "Editing tasks are linked to specific deliverables.",
		examples: ["Highlight film", "Teaser", "Full wedding film"],
		outro: "Editors can track the progress of each deliverable independently.",
	},
	cta: { text: "Organize Your Editing Workflow", href: "/login" },
};

const teamRolesData = {
	title: "Built for Small Production Teams",
	intro: "Most wedding videographers operate as small studios or independent filmmakers. Timioo was designed with this reality in mind. The platform supports clear role distribution across small production teams.",
	rolesIntro: "Typical roles include:",
	roles: [
		{
			title: "Producer",
			description: "Coordinates the project and administrative tasks.",
		},
		{
			title: "Cinematographer",
			description: "Handles filming sessions and production tasks.",
		},
		{
			title: "Editor",
			description: "Manages post-production deliverables.",
		},
	],
	outro: "This structure allows small teams to maintain clarity across every project.",
};

const expensesData = {
	title: "Track Expenses for Every Production",
	paragraphs: [
		"Video productions often involve additional costs such as travel, equipment rentals and assistants.",
		"Timioo allows studios to record expenses associated with each project.",
		"This helps maintain financial visibility across productions and understand the real cost of each wedding project.",
	],
};

const systemDesignedData = {
	title: "A System Designed for Wedding Video Production",
	intro: "Timioo is not just another project management tool. It is a production system built specifically for wedding videographers. Instead of forcing filmmakers to adapt to generic tools, Timioo organizes projects around the natural workflow of video production.",
	bulletIntro: "This allows studios to:",
	bullets: [
		"Manage multiple weddings simultaneously",
		"Coordinate filming teams",
		"Track editing deliverables",
		"Maintain organized workflows",
	],
	outro: "All without spending time configuring complicated software.",
};

const finalCtaData = {
	title: "Start Organizing Your Wedding Video Projects Today",
	subtitle:
		"Timioo helps wedding videographers bring structure to their production workflow.",
	description:
		"Manage clients, organize filming sessions, coordinate production tasks and track editing deliverables in one place.",
	cta: { text: "Start Your Free 30-Day Trial", href: "/login" },
	ctaNote: "No credit card required.",
};

const faqItems = [
	{
		question: "What is Timioo?",
		answer: (
			<div className="space-y-3">
				<p>
					Timioo is project management software designed specifically
					for wedding videographers and video production teams.
				</p>
				<p>
					The platform helps filmmakers organize their clients, filming
					sessions, production tasks and editing deliverables in one
					structured workflow built for video production.
				</p>
				<p>
					Unlike generic project management tools, Timioo already
					comes configured for the workflow of wedding filmmakers,
					allowing you to start organizing projects immediately.
				</p>
			</div>
		),
	},
	{
		question: "Do I need to configure the system before using it?",
		answer: (
			<div className="space-y-3">
				<p>No.</p>
				<p>
					Timioo already includes a workflow structure designed
					specifically for wedding video production. Your projects are
					automatically organized using this structure:
				</p>
				<ul className="list-disc list-inside space-y-1 pl-2">
					<li>Contact</li>
					<li>Project</li>
					<li>Wedding / Event</li>
					<li>Filming Sessions</li>
					<li>Production Tasks</li>
					<li>Post-Production Tasks</li>
					<li>Delivery</li>
				</ul>
				<p>
					This means you can start using the system immediately
					without spending time building templates or configuring
					complex workflows.
				</p>
			</div>
		),
	},
	{
		question:
			"How difficult is it to migrate my existing projects into Timioo?",
		answer: (
			<div className="space-y-3">
				<p>This is one of the most common questions videographers ask.</p>
				<p>
					Timioo includes tools that help transfer your existing
					projects into the platform.
				</p>
				<p>
					Additionally, a Timioo onboarding agent assists new users
					during the migration process to help organize their projects
					inside the system.
				</p>
				<p>
					This makes it much easier to move from spreadsheets or other
					tools into a structured workflow.
				</p>
			</div>
		),
	},
	{
		question: "Can I invite my team to work inside Timioo?",
		answer: (
			<div className="space-y-3">
				<p>
					Yes. You can invite all the people involved in your
					productions. This may include:
				</p>
				<ul className="list-disc list-inside space-y-1 pl-2">
					<li>Videographers</li>
					<li>Editors</li>
					<li>Assistants</li>
					<li>Producers</li>
				</ul>
				<p>
					Team members can be assigned to specific projects or tasks
					depending on their responsibilities.
				</p>
			</div>
		),
	},
	{
		question:
			"Can team members see the entire project or only their tasks?",
		answer: (
			<div className="space-y-3">
				<p>Access depends on how the team member is assigned.</p>
				<p>
					If a person is assigned to the entire project, they can see
					all the information related to that project.
				</p>
				<p>
					If they are assigned only to a specific task, they will only
					see that task.
				</p>
				<p>
					This allows studios to control visibility and keep workflows
					organized for each team member.
				</p>
			</div>
		),
	},
	{
		question: "Can I upload files and links inside projects?",
		answer: (
			<div className="space-y-3">
				<p>Yes.</p>
				<p>
					Timioo allows users to upload files and add links directly
					inside projects.
				</p>
				<p>
					Each project includes organized spaces where you can attach
					the files, links and resources related to that production.
				</p>
				<p>
					This helps keep all project information centralized and
					accessible to the team.
				</p>
			</div>
		),
	},
	{
		question: "What information can be included in a filming session?",
		answer: (
			<div className="space-y-3">
				<p>
					Filming sessions contain the key information needed for each
					moment of production. Sessions can include:
				</p>
				<ul className="list-disc list-inside space-y-1 pl-2">
					<li>Date</li>
					<li>Time</li>
					<li>Location</li>
					<li>Files</li>
					<li>Notes</li>
					<li>Additional production details</li>
				</ul>
				<p>
					This allows cinematographers to quickly access the
					information relevant to their filming responsibilities.
				</p>
			</div>
		),
	},
	{
		question: "Does Timioo help manage editing workflows?",
		answer: (
			<div className="space-y-3">
				<p>Yes.</p>
				<p>
					Timioo separates production tasks and post-production tasks
					to help teams organize their editing workflow more clearly.
				</p>
				<p>
					Editing tasks can be associated with specific deliverables
					such as:
				</p>
				<ul className="list-disc list-inside space-y-1 pl-2">
					<li>Highlight film</li>
					<li>Teaser</li>
					<li>Full wedding film</li>
				</ul>
				<p>
					This allows editors and producers to track progress across
					each deliverable.
				</p>
			</div>
		),
	},
	{
		question: "Does Timioo send reminders for tasks or deadlines?",
		answer: (
			<div className="space-y-3">
				<p>Yes.</p>
				<p>
					Timioo sends notifications and reminders by email to help
					team members stay aware of upcoming tasks and deadlines.
				</p>
				<p>
					This helps keep production timelines organized across the
					team.
				</p>
			</div>
		),
	},
	{
		question: "Are there roles and permissions inside the platform?",
		answer: (
			<div className="space-y-3">
				<p>Yes.</p>
				<p>
					Each team member can have a specific role inside the
					platform, such as:
				</p>
				<ul className="list-disc list-inside space-y-1 pl-2">
					<li>Owner</li>
					<li>Admin</li>
					<li>Videographer</li>
					<li>Editor</li>
				</ul>
				<p>
					Permissions can be managed by the project admin to control
					access and responsibilities.
				</p>
			</div>
		),
	},
	{
		question: "Is Timioo only for large studios?",
		answer: (
			<div className="space-y-3">
				<p>No.</p>
				<p>
					Timioo was designed specifically for independent filmmakers
					and small production teams.
				</p>
				<p>
					Whether you work solo or with a small team, the platform
					helps bring structure to your production workflow.
				</p>
			</div>
		),
	},
	{
		question: "Can I manage multiple weddings at the same time?",
		answer: (
			<div className="space-y-3">
				<p>Yes.</p>
				<p>
					Timioo allows you to manage multiple projects
					simultaneously.
				</p>
				<p>
					Each project contains its own clients, filming sessions,
					tasks and deliverables so you can maintain clear
					organization across all your productions.
				</p>
			</div>
		),
	},
	{
		question: "Is there a free trial?",
		answer: (
			<div className="space-y-3">
				<p>Yes.</p>
				<p>
					You can start using Timioo with a 30-day free trial. This
					allows you to explore the platform and organize your
					projects without any commitment.
				</p>
			</div>
		),
	},
];

export {
	heroData,
	genericToolsData,
	workflowData,
	manageProjectsData,
	filmingSessionsData,
	productionEditingData,
	teamRolesData,
	expensesData,
	systemDesignedData,
	finalCtaData,
	faqItems,
};
