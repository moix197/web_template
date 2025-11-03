"use client";

import { FaSortUp } from "@react-icons/all-files/fa/FaSortUp";
import { FaSortDown } from "@react-icons/all-files/fa/FaSortDown";
import { FaSort } from "@react-icons/all-files/fa/FaSort";

interface SortToggleProps {
    field: string;
    currentSortField: string;
    currentSortOrder: "asc" | "desc";
    onSortChange: (field: string, order: "asc" | "desc") => void;
    label?: string;
}

function SortToggle({
    field,
    currentSortField,
    currentSortOrder,
    onSortChange,
    label,
}: SortToggleProps) {
    const isActive = currentSortField === field;

    const handleClick = () => {
        if (!isActive) {
            // Not currently sorted by this field, start with ascending
            onSortChange(field, "asc");
        } else {
            // Toggle between asc and desc
            onSortChange(field, currentSortOrder === "asc" ? "desc" : "asc");
        }
    };

    return (
        <button
            onClick={handleClick}
            className="flex items-center gap-1 hover:text-blue-400 transition-colors uppercase"
            title={`Sort by ${label || field}`}
        >
            {label && <span>{label}</span>}
            {isActive ? (
                currentSortOrder === "asc" ? (
                    <FaSortUp className="w-3 h-3 text-blue-400" />
                ) : (
                    <FaSortDown className="w-3 h-3 text-blue-400" />
                )
            ) : (
                <FaSort className="w-3 h-3 opacity-30" />
            )}
        </button>
    );
}

export { SortToggle };
