"use client";

import { useState, useEffect } from "react";
import { HiMenu } from "@react-icons/all-files/hi/HiMenu";
import { HiArrowRight } from "@react-icons/all-files/hi/HiArrowRight";
import { DrawerBasic } from "../drawers/DrawerBasic";
import { uiStrings, useLocale } from "@moix197/i18n";

interface Section {
    id: string;
    title: string;
}

interface SectionNavigatorProps {
    /**
     * Sections to display in the navigator
     * If not provided, will auto-detect sections with data-page-key attribute
     */
    sections?: Section[];

    /**
     * Whether to show the navigator on desktop as well
     * @default false (mobile only)
     */
    showOnDesktop?: boolean;

    /**
     * Custom className for the floating button
     */
    className?: string;

    /**
     * Scroll offset in pixels (useful if you have a sticky header)
     * @default 80
     */
    scrollOffset?: number;
}

function SectionNavigator({
    sections: propSections,
    showOnDesktop = true,
    className,
    scrollOffset = 80,
}: SectionNavigatorProps) {
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [detectedSections, setDetectedSections] = useState<Section[]>([]);
    const { locale } = useLocale();

    // Auto-detect sections if not provided
    useEffect(() => {
        if (propSections) return;

        // Helper to check if section is in a visible tab
        const isInVisibleTab = (element: Element): boolean => {
            // Find closest tab panel ancestor
            const tabPanel = element.closest('[role="tabpanel"]');
            if (!tabPanel) return true; // No tab panel = always visible

            // Check if tab panel is hidden
            return tabPanel.getAttribute("aria-hidden") !== "true";
        };

        const detectSections = () => {
            const sectionElements =
                document.querySelectorAll("[data-page-key]");
            const sections: Section[] = [];

            sectionElements.forEach((element) => {
                // Skip sections in hidden tabs
                if (!isInVisibleTab(element)) return;

                const id = element.getAttribute("data-page-key");
                const heading = element.querySelector("h3");

                if (id && heading?.textContent) {
                    sections.push({
                        id,
                        title: heading.textContent,
                    });
                }
            });

            setDetectedSections(sections);
        };

        // Detect on mount
        detectSections();

        // Optional: Re-detect if DOM changes (useful for dynamic content)
        const observer = new MutationObserver(detectSections);
        observer.observe(document.body, { childList: true, subtree: true });

        return () => observer.disconnect();
    }, [propSections]);

    const sections = propSections || detectedSections;

    // Smooth scroll to section
    const scrollToSection = (sectionId: string) => {
        const element = document.querySelector(
            `[data-page-key="${sectionId}"]`
        );

        if (element) {
            const elementPosition = element.getBoundingClientRect().top;
            const offsetPosition =
                elementPosition + window.pageYOffset - scrollOffset;

            window.scrollTo({
                top: offsetPosition,
                behavior: "smooth",
            });

            // If section is collapsed, expand it
            const button = element.querySelector(
                "button[aria-expanded='false']"
            );
            if (button) {
                (button as HTMLButtonElement).click();
            }

            // Close drawer after scrolling
            setIsDrawerOpen(false);
        }
    };

    // Don't render if no sections
    if (sections.length === 0) {
        return null;
    }

    return (
        <>
            {/* Floating Action Button */}
            <div
                className={`
                    fixed bottom-6 right-6 z-40
                    ${!showOnDesktop ? "md:hidden" : ""}
                    ${className || ""}
                `}
            >
                <button
                    type="button"
                    onClick={() => setIsDrawerOpen(true)}
                    className={`
                        flex items-center gap-2 px-4 py-3 rounded-lg shadow-lg
                        bg-blue-600 hover:bg-blue-700 active:bg-blue-800
                        text-white font-medium
                        transition-all duration-200
                        min-h-[44px] min-w-[44px]
                        focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2
                    `}
                    aria-label={uiStrings.nav.navigateToSection[locale]}
                    title={uiStrings.nav.jumpToSection[locale]}
                >
                    <HiMenu className="w-5 h-5" aria-hidden="true" />
                    <span className="text-sm hidden sm:inline">{uiStrings.nav.jumpTo[locale]}</span>
                </button>
            </div>

            {/* Drawer Menu */}
            <DrawerBasic
                openDrawer={isDrawerOpen}
                setOpenDrawer={setIsDrawerOpen}
                title={uiStrings.nav.jumpToSection[locale]}
                position="bottom"
                className="max-h-[60vh]"
            >
                <div className="space-y-1">
                    {sections.map((section) => (
                        <button
                            key={section.id}
                            type="button"
                            onClick={() => scrollToSection(section.id)}
                            className={`
                                w-full px-4 py-3 text-left
                                flex items-center gap-3
                                text-gray-200 hover:text-white hover:bg-gray-700
                                rounded-lg transition-colors
                                focus:outline-none focus:bg-gray-700 focus:ring-2 focus:ring-inset focus:ring-blue-500
                                min-h-[44px]
                            `}
                        >
                            <HiArrowRight
                                className="w-5 h-5 text-blue-400 flex-shrink-0"
                                aria-hidden="true"
                            />
                            <span className="font-medium">{section.title}</span>
                        </button>
                    ))}
                </div>
            </DrawerBasic>
        </>
    );
}

export { SectionNavigator };
export type { SectionNavigatorProps, Section };
