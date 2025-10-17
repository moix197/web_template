"use client";

import { useState, useRef, useEffect } from "react";
import { FaChevronDown } from "@react-icons/all-files/fa/FaChevronDown";

interface GenericDropdownProps<T> {
    items: T[];
    onSelect: (item: T) => void;
    renderItem: (item: T) => React.ReactNode;
    renderTrigger?: () => React.ReactNode;
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    emptyMessage?: string;
    maxHeight?: string;
    className?: string;
}

function GenericDropdown<T>({
    items,
    onSelect,
    renderItem,
    renderTrigger,
    label,
    icon: Icon,
    emptyMessage = "No items available",
    maxHeight = "max-h-96",
    className = "",
}: GenericDropdownProps<T>) {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                dropdownRef.current &&
                !dropdownRef.current.contains(event.target as Node)
            ) {
                setIsOpen(false);
            }
        };

        if (isOpen) {
            document.addEventListener("mousedown", handleClickOutside);
        }

        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, [isOpen]);

    const handleSelect = (item: T) => {
        onSelect(item);
        setIsOpen(false);
    };

    return (
        <div className={`relative ${className}`} ref={dropdownRef}>
            {/* Trigger Button */}
            {renderTrigger ? (
                <div onClick={() => setIsOpen(!isOpen)}>{renderTrigger()}</div>
            ) : (
                <button
                    onClick={() => setIsOpen(!isOpen)}
                    className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-200 bg-gray-700 rounded-lg hover:bg-gray-600 transition-colors"
                >
                    {Icon && <Icon className="w-4 h-4" />}
                    <span>{label}</span>
                    <FaChevronDown
                        className={`w-3 h-3 transition-transform ${
                            isOpen ? "rotate-180" : ""
                        }`}
                    />
                </button>
            )}

            {/* Dropdown Menu */}
            {isOpen && (
                <div
                    className={`absolute right-0 mt-2 w-64 bg-gray-800 border border-gray-700 rounded-lg shadow-lg z-50 ${maxHeight} overflow-y-auto`}
                >
                    {items.length === 0 ? (
                        <div className="px-4 py-3 text-sm text-gray-400 text-center">
                            {emptyMessage}
                        </div>
                    ) : (
                        <div className="py-1">
                            {items.map((item, index) => (
                                <div
                                    key={index}
                                    onClick={() => handleSelect(item)}
                                    className="px-4 py-2 text-sm text-gray-200 hover:bg-gray-700 cursor-pointer transition-colors"
                                >
                                    {renderItem(item)}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export { GenericDropdown };
