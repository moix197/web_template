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

export {
	heroData,
	problemData,
	workflowData,
	featuresData,
	teamRolesData,
	statsData,
	finalCtaData,
};
