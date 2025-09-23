"use client";

import { useState, useEffect, useMemo } from "react";
import {
    FaFilter,
    FaTimes,
    FaSearch,
} from "@react-icons/all-files/fa/FaFilter";
import { FaTimes as FaTimesAlt } from "@react-icons/all-files/fa/FaTimes";
import { FaSearch as FaSearchAlt } from "@react-icons/all-files/fa/FaSearch";
import { Button, Card } from "flowbite-react";
import InputText from "@moix197/forms/src/components/InputText";

interface FilterField {
    name: string;
    label: string;
    type?: "text" | "select" | "date";
    placeholder?: string;
    validation?: string;
}

interface DataFilterProps {
    fields: FilterField[];
    onFiltersChange: (filters: Record<string, any>) => void;
    onClearFilters: () => void;
    className?: string;
}

function DataFilter({
    fields,
    onFiltersChange,
    onClearFilters,
    className = "",
}: DataFilterProps) {
    const [filters, setFilters] = useState<Record<string, any>>({});
    const [isExpanded, setIsExpanded] = useState(false);
    const [searchTimeout, setSearchTimeout] = useState<NodeJS.Timeout | null>(
        null
    );

    // Debounced filter application (500ms delay)
    useEffect(() => {
        if (searchTimeout) {
            clearTimeout(searchTimeout);
        }

        const timeout = setTimeout(() => {
            onFiltersChange(filters);
        }, 500);

        setSearchTimeout(timeout);

        return () => {
            if (timeout) clearTimeout(timeout);
        };
    }, [filters]);

    const hasActiveFilters = useMemo(() => {
        return Object.values(filters).some(
            (value) => value && value.toString().trim() !== ""
        );
    }, [filters]);

    const handleFilterChange = (fieldName: string, value: any) => {
        setFilters((prev) => ({
            ...prev,
            [fieldName]: value,
        }));
    };

    const handleClearFilters = () => {
        setFilters({});
        onClearFilters();
    };

    const toggleExpanded = () => {
        setIsExpanded(!isExpanded);
    };

    return (
        <div className={`mb-4 ${className}`}>
            {/* Filter Toggle Button */}
            <div className="flex items-center justify-between mb-2">
                <Button
                    color="gray"
                    size="sm"
                    onClick={toggleExpanded}
                    className="flex items-center gap-2"
                >
                    <FaFilter className="w-4 h-4" />
                    <span>Filters</span>
                    {hasActiveFilters && (
                        <span className="bg-blue-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs">
                            {
                                Object.values(filters).filter(
                                    (v) => v && v.toString().trim()
                                ).length
                            }
                        </span>
                    )}
                </Button>

                {hasActiveFilters && (
                    <Button
                        color="light"
                        size="sm"
                        onClick={handleClearFilters}
                        className="flex items-center gap-2"
                    >
                        <FaTimesAlt className="w-3 h-3" />
                        <span>Clear</span>
                    </Button>
                )}
            </div>

            {/* Filter Panel */}
            {isExpanded && (
                <Card className="border border-gray-600 bg-gray-900">
                    <div className="space-y-4">
                        <div className="flex items-center gap-2 mb-4">
                            <FaSearchAlt className="w-4 h-4 text-gray-400" />
                            <h3 className="text-lg font-semibold text-secondary">
                                Filter Results
                            </h3>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {fields.map((field) => (
                                <div key={field.name}>
                                    <InputText
                                        name={field.name}
                                        label={field.label}
                                        placeholder={
                                            field.placeholder ||
                                            `Filter by ${field.label.toLowerCase()}...`
                                        }
                                        value={filters[field.name] || ""}
                                        setValue={(value: any) =>
                                            handleFilterChange(
                                                field.name,
                                                value
                                            )
                                        }
                                        validation={field.validation || "text"}
                                        type={field.type || "text"}
                                    />
                                </div>
                            ))}
                        </div>

                        <div className="flex justify-between items-center pt-4 border-t border-gray-600">
                            <span className="text-sm text-gray-400">
                                {hasActiveFilters
                                    ? `${
                                          Object.values(filters).filter(
                                              (v) => v && v.toString().trim()
                                          ).length
                                      } filter(s) active`
                                    : "No filters applied"}
                            </span>

                            <div className="flex gap-2">
                                <Button
                                    color="light"
                                    size="sm"
                                    onClick={handleClearFilters}
                                    disabled={!hasActiveFilters}
                                >
                                    Clear All
                                </Button>
                                <Button
                                    color="blue"
                                    size="sm"
                                    onClick={toggleExpanded}
                                >
                                    Done
                                </Button>
                            </div>
                        </div>
                    </div>
                </Card>
            )}
        </div>
    );
}

export { DataFilter };
