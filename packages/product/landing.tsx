import { FaStream } from "@react-icons/all-files/fa/FaStream";
import { FaUsers } from "@react-icons/all-files/fa/FaUsers";
import { FaBolt } from "@react-icons/all-files/fa/FaBolt";
import { FaThLarge } from "@react-icons/all-files/fa/FaThLarge";
import { FaExclamationTriangle } from "@react-icons/all-files/fa/FaExclamationTriangle";
import { FaClock } from "@react-icons/all-files/fa/FaClock";
import { FaProjectDiagram } from "@react-icons/all-files/fa/FaProjectDiagram";
import { FaVideo } from "@react-icons/all-files/fa/FaVideo";
import { FaTasks } from "@react-icons/all-files/fa/FaTasks";
import { FaFilm } from "@react-icons/all-files/fa/FaFilm";
import { FaDollarSign } from "@react-icons/all-files/fa/FaDollarSign";
import { FaFolderOpen } from "@react-icons/all-files/fa/FaFolderOpen";
import { FaUserTie } from "@react-icons/all-files/fa/FaUserTie";
import { FaCamera } from "@react-icons/all-files/fa/FaCamera";
import { FaCut } from "@react-icons/all-files/fa/FaCut";
import { FaEnvelope } from "@react-icons/all-files/fa/FaEnvelope";
import { FaRobot } from "@react-icons/all-files/fa/FaRobot";

const heroData = {
	title: "Project Management Built for Wedding Videographers",
	subtitle:
		"One structured workflow for your clients, filming sessions, tasks, and deliverables.",
	stats: [
		{ icon: FaStream, label: "6-step workflow" },
		{ icon: FaUsers, label: "Multiple team roles" },
		{ icon: FaBolt, label: "0 setup time" },
	],
	cta: { text: "Start Your Free 30-Day Trial", href: "/login" },
	ctaNote: "No credit card required.",
};

const problemData = {
	title: "Stop Juggling 5 Different Tools",
	intro: "Spreadsheets, task apps, email threads — none of them were designed for video production.",
	stats: [
		{
			icon: FaThLarge,
			number: "5+",
			label: "Disconnected tools per studio",
		},
		{
			icon: FaExclamationTriangle,
			number: "60%",
			label: "Of project info scattered across platforms",
		},
		{
			icon: FaClock,
			number: "10+",
			label: "Hours per week lost to manual organization",
		},
	],
	closer: "Timioo replaces that chaos with one system built for how you actually work.",
	cta: { text: "Start Organizing Your Projects", href: "/login" },
};

const workflowData = {
	title: "A Workflow Already Built for You",
	intro: "No templates to configure. Your projects are automatically organized from day one.",
	setup: {
		label: "One-Time Setup — We Can Do It for You",
		steps: [
			"Create your account",
			"Name your workspace",
			"Import your data via CSV",
		],
	},
	project: {
		label: "Per-Project Workflow",
		steps: [
			"Create Project",
			"Plan Deliverables",
			"Schedule Sessions",
			"Manage Production",
			"Manage Editing",
			"Deliver & Review",
		],
	},
	cta: { text: "See the Workflow in Action", href: "/login" },
};

const featuresData = {
	title: "One Platform for Your Entire Production",
	intro: "Everything your studio needs — from first client contact to final delivery.",
	features: [
		{
			icon: FaProjectDiagram,
			title: "Project Management",
			description: "Centralize clients, schedules, and deliverables",
		},
		{
			icon: FaVideo,
			title: "Filming Sessions",
			description: "Organize each moment from rehearsal to reception",
		},
		{
			icon: FaTasks,
			title: "Production Tasks",
			description: "Coordinate your filming team on set",
		},
		{
			icon: FaFilm,
			title: "Editing & Delivery",
			description: "Track every deliverable from rough cut to final",
		},
		{
			icon: FaDollarSign,
			title: "Expense Tracking",
			description: "Record costs per project for real profitability",
		},
		{
			icon: FaFolderOpen,
			title: "File Management",
			description: "Keep files and links organized per project",
		},
		{
			icon: FaEnvelope,
			title: "Email Integration",
			description: "Send and receive client emails directly from your projects",
		},
		{
			icon: FaRobot,
			title: "AI Email Drafts",
			description: "Generate context-aware replies using your project data",
		},
	],
	cta: { text: "Try Timioo Free for 30 Days", href: "/login" },
};

const teamRolesData = {
	title: "Built for Small Production Teams",
	intro: "Clear role distribution designed for indie filmmakers and small studios.",
	roles: [
		{
			icon: FaUserTie,
			title: "Producer",
			description: "Coordinates the project and administrative tasks.",
		},
		{
			icon: FaCamera,
			title: "Cinematographer",
			description: "Handles filming sessions and production tasks.",
		},
		{
			icon: FaCut,
			title: "Editor",
			description: "Manages post-production deliverables.",
		},
	],
};

const statsData = {
	tagline: "Built specifically for wedding video production",
	stats: [
		{ number: "6 steps", label: "Built-in production workflow" },
		{ number: "100%", label: "Ready to use, zero configuration" },
		{
			number: "1 platform",
			label: "Replaces your spreadsheets, task apps, and email chains",
		},
	],
};

const finalCtaData = {
	title: "Start Organizing Your Projects Today",
	description:
		"Manage clients, filming sessions, production tasks, and deliverables — all in one place.",
	cta: { text: "Start Your Free 30-Day Trial", href: "/login" },
	ctaNote: "No credit card required.",
};

const faqItems = [
	{
		question: "Do I need to configure the system before using it?",
		answer: (
			<div className="space-y-3">
				<p>No. Timioo comes with a pre-built workflow for wedding video production. Your projects are automatically organized into 7 steps — from contact to delivery.</p>
				<p>You can start using the system immediately without building templates or configuring workflows.</p>
			</div>
		),
	},
	{
		question: "How difficult is it to migrate my existing projects?",
		answer: (
			<div className="space-y-3">
				<p>Timioo includes migration tools and an onboarding agent that assists you during the process.</p>
				<p>Moving from spreadsheets or other tools into a structured workflow is straightforward.</p>
			</div>
		),
	},
	{
		question: "Can I invite my team to work inside Timioo?",
		answer: (
			<div className="space-y-3">
				<p>Yes. Invite videographers, editors, assistants, and producers. Team members can be assigned to specific projects or tasks depending on their responsibilities.</p>
			</div>
		),
	},
	{
		question: "Can team members see the entire project or only their tasks?",
		answer: (
			<div className="space-y-3">
				<p>Access depends on assignment. Members assigned to the full project see everything; those assigned to specific tasks only see their tasks.</p>
				<p>This lets studios control visibility and keep workflows organized per team member.</p>
			</div>
		),
	},
	{
		question: "What information can be included in a filming session?",
		answer: (
			<div className="space-y-3">
				<p>Each session can include date, time, location, files, notes, and additional production details.</p>
				<p>Cinematographers can quickly access exactly what they need for each filming moment.</p>
			</div>
		),
	},
	{
		question: "Does Timioo help manage editing workflows?",
		answer: (
			<div className="space-y-3">
				<p>Yes. Timioo separates production and post-production tasks. Editing tasks link to specific deliverables like highlight films, teasers, and full wedding films.</p>
				<p>Editors and producers can track progress across each deliverable independently.</p>
			</div>
		),
	},
	{
		question: "Are there roles and permissions inside the platform?",
		answer: (
			<div className="space-y-3">
				<p>Yes. Team members can have roles such as Owner, Admin, Videographer, or Editor. Permissions are managed by the project admin to control access and responsibilities.</p>
			</div>
		),
	},
	{
		question: "Is Timioo only for large studios?",
		answer: (
			<div className="space-y-3">
				<p>No. Timioo was designed specifically for independent filmmakers and small production teams. Whether you work solo or with a small crew, the platform brings structure to your workflow.</p>
			</div>
		),
	},
];

export {
	heroData,
	problemData,
	workflowData,
	featuresData,
	teamRolesData,
	statsData,
	finalCtaData,
	faqItems,
};
