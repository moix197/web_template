"use client";

import { FaCompass } from "@react-icons/all-files/fa/FaCompass";
import { FaTimes } from "@react-icons/all-files/fa/FaTimes";

interface CommandPaletteFABProps {
    onClick: () => void;
    isOpen?: boolean;
    className?: string;
}

/**
 * Floating Action Button for Command Palette
 * Mobile-only trigger for quick navigation
 * Positioned in bottom-right corner, touch-optimized
 * Icon swaps from Compass (open) to X (close) based on state
 */
export function CommandPaletteFAB({
    onClick,
    isOpen = false,
    className = "",
}: CommandPaletteFABProps) {
    return (
        <button
            onClick={onClick}
            className={`
                fixed bottom-16 right-4 z-50
                ${isOpen ? 'hidden' : 'md:hidden'}
                w-14 h-14
                bg-blue-600 dark:bg-blue-500
                text-white
                rounded-full
                shadow-lg
                flex items-center justify-center
                transition-transform duration-150
                active:scale-110
                hover:bg-blue-700 dark:hover:bg-blue-600
                focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2
                ${className}
            `}
            aria-label={isOpen ? "Close quick navigation" : "Open quick navigation"}
            aria-pressed={isOpen}
            type="button"
        >
            {/* Icon container with smooth swap transition */}
            <div className="relative w-6 h-6">
                {/* Compass icon (visible when closed) */}
                <div
                    className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${
                        isOpen
                            ? "opacity-0 scale-0 rotate-180"
                            : "opacity-100 scale-100 rotate-0"
                    }`}
                >
                    <FaCompass size={24} />
                </div>

                {/* X icon (visible when open) */}
                <div
                    className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${
                        isOpen
                            ? "opacity-100 scale-100 rotate-0"
                            : "opacity-0 scale-0 rotate-180"
                    }`}
                >
                    <FaTimes size={24} />
                </div>
            </div>
        </button>
    );
}
