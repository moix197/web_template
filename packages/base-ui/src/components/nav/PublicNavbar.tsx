"use client";

import { useState } from "react";
import { SolidButton } from "../buttons/GeneralButtons";

interface NavLink {
	name: string;
	href: string;
}

interface PublicNavbarProps {
	brand: { name: string; href: string; src?: string; alt?: string };
	navItems: NavLink[];
	ctaButton?: { text: string; href: string };
	className?: string;
}

function PublicNavbar({
	brand,
	navItems,
	ctaButton,
	className = "",
}: PublicNavbarProps) {
	const [isMenuOpen, setIsMenuOpen] = useState(false);

	function handleAnchorClick(
		e: React.MouseEvent<HTMLAnchorElement>,
		href: string,
	) {
		if (!href.startsWith("#")) return;
		e.preventDefault();
		const target = document.querySelector(href);
		if (target) {
			target.scrollIntoView({ behavior: "smooth" });
		}
		setIsMenuOpen(false);
	}

	return (
		<nav
			className={`fixed top-0 left-0 right-0 z-50 bg-primary border-b border-fourth flex items-center px-5 md:px-10 py-2.5 md:py-3 ${className}`}
		>
			<div className="w-full max-w-screen-2xl mx-auto flex items-center justify-between">
				<a href={brand.href} className="text-third font-bold text-lg">
					{brand.name}
				</a>

				{/* Desktop nav */}
				<div className="hidden md:flex items-center gap-6">
					{navItems.map((item) => (
						<a
							key={item.name}
							href={item.href}
							onClick={(e) => handleAnchorClick(e, item.href)}
							className="text-secondary/70 hover:text-third text-sm transition-colors py-1.5 px-2"
						>
							{item.name}
						</a>
					))}
					{ctaButton && (
						<SolidButton href={ctaButton.href} className="!py-2 !px-4">
							{ctaButton.text}
						</SolidButton>
					)}
				</div>

				{/* Mobile hamburger */}
				<button
					className="md:hidden text-secondary p-1"
					onClick={() => setIsMenuOpen(!isMenuOpen)}
					aria-label={isMenuOpen ? "Close menu" : "Open menu"}
				>
					{isMenuOpen ? (
						<svg
							className="w-6 h-6"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth={2}
								d="M6 18L18 6M6 6l12 12"
							/>
						</svg>
					) : (
						<svg
							className="w-6 h-6"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth={2}
								d="M4 6h16M4 12h16M4 18h16"
							/>
						</svg>
					)}
				</button>
			</div>

			{/* Mobile menu */}
			{isMenuOpen && (
				<div className="absolute top-full left-0 right-0 bg-primary border-b border-fourth md:hidden flex flex-col py-4 px-5 gap-3">
					{navItems.map((item) => (
						<a
							key={item.name}
							href={item.href}
							onClick={(e) => handleAnchorClick(e, item.href)}
							className="text-secondary/70 hover:text-third text-sm py-2 transition-colors"
						>
							{item.name}
						</a>
					))}
					{ctaButton && (
						<div className="mt-2">
							<SolidButton href={ctaButton.href}>
								{ctaButton.text}
							</SolidButton>
						</div>
					)}
				</div>
			)}
		</nav>
	);
}

export { PublicNavbar };
export type { PublicNavbarProps };
