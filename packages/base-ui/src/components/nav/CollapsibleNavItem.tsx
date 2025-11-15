"use client";

import Link from "next/link";
import { useState, type FC, type SVGProps } from "react";
import { useRouter } from "next/navigation";

interface CollapsibleNavItemProps {
    icon?: FC<SVGProps<SVGSVGElement>>;
    label: string;
    href: string;
    isOpen: boolean;
    onToggle: () => void;
    onLabelClick: () => void;
    onPrefetch: () => void;
    children: React.ReactNode;
    isTouch: boolean;
}

/**
 * Custom collapsible navigation item with dual-purpose interaction:
 * - Click label: Navigate to page (with prefetch support)
 * - Click chevron: Toggle open/close
 *
 * This component is designed to be library-agnostic and easy to replace
 * when migrating from Flowbite to another UI library.
 */
export function CollapsibleNavItem({
    icon: Icon,
    label,
    href,
    isOpen,
    onToggle,
    onLabelClick,
    onPrefetch,
    children,
    isTouch,
}: CollapsibleNavItemProps) {
    const router = useRouter();

    return (
        <div>
            {/* Collapse button with Flowbite styling (for now) */}
            <button
                type="button"
                className="group flex w-full items-center rounded-lg p-2 text-secondary font-normal text-secondary transition duration-75 hover:bg-gray-700 hover:text-primary dark:hover:text-secondary cursor-pointer"
                onClick={(e) => {
                    // Detect if click was on chevron or label area
                    const target = e.target as HTMLElement;
                    const isChevronClick = target.closest(".collapse-chevron");

                    if (isChevronClick) {
                        onToggle();
                    }
                }}
            >
                {/* Icon */}
                {Icon && (
                    <Icon className="h-5 w-5 text-secondary transition duration-75 opacity-60 group:hover:text-primary" />
                )}

                {/* Label as Link for prefetching */}
                <Link
                    href={href}
                    className="uppercase font-bold text-xs ml-3 flex-1 whitespace-nowrap text-left cursor-pointer"
                    onClick={(e) => {
                        e.stopPropagation(); // Prevent button toggle
                        onLabelClick();
                    }}
                    onMouseEnter={
                        !isTouch
                            ? () => {
                                  onPrefetch();
                                  router.prefetch(href);
                              }
                            : undefined
                    }
                    onTouchStart={
                        isTouch
                            ? () => {
                                  onPrefetch();
                                  router.prefetch(href);
                              }
                            : undefined
                    }
                >
                    {label}
                </Link>

                {/* Chevron icon */}
                <svg
                    className={`collapse-chevron h-5 w-5 transition duration-200 ${
                        isOpen ? "rotate-180" : ""
                    }`}
                    fill="currentColor"
                    viewBox="0 0 20 20"
                    xmlns="http://www.w3.org/2000/svg"
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggle();
                    }}
                >
                    <path
                        fillRule="evenodd"
                        d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                        clipRule="evenodd"
                    />
                </svg>
            </button>

            {/* Children container */}
            {isOpen && <div className="space-y-2 py-2 pb-0">{children}</div>}
        </div>
    );
}
