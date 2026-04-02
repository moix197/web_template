"use client";

import { useState } from "react";
import { SectionLayout } from "./SectionLayout";
import { TitleSection } from "../titles/Titles";

interface FAQItem {
	question: string;
	answer: React.ReactNode;
}

interface FAQProps {
	title?: string;
	items: FAQItem[];
	className?: string;
	dividers?: {
		top?: { type?: string; className?: string };
		bottom?: { type?: string; className?: string };
	} | null;
}

function FAQItemRow({ item }: { item: FAQItem }) {
	const [isOpen, setIsOpen] = useState(false);

	return (
		<div className="border-b border-fourth">
			<button
				className="w-full flex items-center justify-between py-5 text-left cursor-pointer"
				onClick={() => setIsOpen(!isOpen)}
				aria-expanded={isOpen}
			>
				<span className="text-secondary font-medium text-lg pr-4">
					{item.question}
				</span>
				<svg
					className={`w-5 h-5 text-third shrink-0 transition-transform duration-200 ${
						isOpen ? "rotate-180" : ""
					}`}
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
				>
					<path
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth={2}
						d="M19 9l-7 7-7-7"
					/>
				</svg>
			</button>
			<div
				className={`overflow-hidden transition-all duration-200 ${
					isOpen ? "max-h-[1000px] pb-5" : "max-h-0"
				}`}
			>
				<div className="text-secondary/70 leading-relaxed">
					{item.answer}
				</div>
			</div>
		</div>
	);
}

function FAQ({ title, items, className = "", dividers = null }: FAQProps) {
	return (
		<SectionLayout className={className} dividers={dividers}>
			<div className="w-full max-w-3xl">
				{title && (
					<div className="text-center mb-10">
						<TitleSection>{title}</TitleSection>
					</div>
				)}
				<div>
					{items.map((item, index) => (
						<FAQItemRow
							key={`faq_item_${index}`}
							item={item}
						/>
					))}
				</div>
			</div>
		</SectionLayout>
	);
}

export { FAQ };
export type { FAQProps, FAQItem };
