"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { FaFilter } from "@react-icons/all-files/fa/FaFilter";
import { FaTimes as FaTimesAlt } from "@react-icons/all-files/fa/FaTimes";
import { FaSearch as FaSearchAlt } from "@react-icons/all-files/fa/FaSearch";
import { Card } from "../ui/card";
import InputText from "@moix197/forms/src/components/InputText";
import InputDate from "@moix197/forms/src/components/InputDate";
import { SolidButton } from "../buttons/GeneralButtons";
import { PresetManager } from "./PresetManager";

interface FilterField {
    name: string;
    label: string;
    type?: "text" | "select" | "date";
    placeholder?: string;
    validation?: string;
    children?: any;
}

interface PresetManagerConfig {
    category: string;
    currentFilters: Record<string, any>;
    currentSort: { field: string; order: "asc" | "desc" };
    onLoadPreset: (preset: any) => void;
    userTenantId?: string;
    activeTenant?: any;
}

interface DataFilterProps {
    fields: FilterField[];
    onFiltersChange: (filters: Record<string, any>) => void;
    onClearFilters: () => void;
    className?: string;
    children?: React.ReactNode;
    initialFilters?: Record<string, any>;
    presetManager?: PresetManagerConfig;
    renderCustomFilters?: (
        handleFilterChange: (name: string, value: any) => void,
        filters: Record<string, any>
    ) => React.ReactNode;
}

function DataFilter({
    fields,
    onFiltersChange,
    onClearFilters,
    className = "",
    children,
    initialFilters = {},
    presetManager,
    renderCustomFilters,
}: DataFilterProps) {
    const [filters, setFilters] = useState<Record<string, any>>(initialFilters);
    const [isExpanded, setIsExpanded] = useState(false);
    const [searchTimeout, setSearchTimeout] = useState<NodeJS.Timeout | null>(
        null
    );
    const isClearingRef = useRef(false);

    // Sync internal state when initialFilters prop changes (e.g., category navigation)
    useEffect(() => {
        setFilters(initialFilters);
    }, [initialFilters]);

    // Debounced filter application (500ms delay)
    // Skip debounce when explicitly clearing filters
    useEffect(() => {
        if (isClearingRef.current) {
            // Reset flag and skip debounce
            isClearingRef.current = false;
            return;
        }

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
        // Set flag to skip debounced effect
        isClearingRef.current = true;

        // Clear any pending debounced updates
        if (searchTimeout) {
            clearTimeout(searchTimeout);
            setSearchTimeout(null);
        }

        // Immediately clear filters (no debounce)
        setFilters({});
        onFiltersChange({});
        onClearFilters();
    };

    const toggleExpanded = () => {
        setIsExpanded(!isExpanded);
    };

    return (
        <div className={`${className}`}>
            {/* Filter Toggle Button */}
            <div className="flex items-center justify-between mb-4">
                {children}

                <div className="flex gap-2">
                    <SolidButton
                        size={"xs"}
                        color="gray"
                        onClick={toggleExpanded}
                        className="flex items-center gap-2 "
                    >
                        <FaFilter className="w-4 h-4" />
                        <span>Filters</span>
                        {hasActiveFilters && (
                            <span className="bg-blue-500 text-secondary rounded-full w-5 h-5 flex items-center justify-center text-xs">
                                {
                                    Object.values(filters).filter(
                                        (v) => v && v.toString().trim()
                                    ).length
                                }
                            </span>
                        )}
                    </SolidButton>

                    {hasActiveFilters && (
                        <SolidButton
                            color="light"
                            size="xs"
                            onClick={handleClearFilters}
                            className="flex items-center gap-2"
                        >
                            <FaTimesAlt className="w-3 h-3" />
                            <span>Clear</span>
                        </SolidButton>
                    )}
                </div>
            </div>

            {/* Filter Panel */}
            {isExpanded && (
                <Card className="border border-gray-600 bg-primary p-4">
                    <div className="space-y-4">
                        <div className="flex items-center gap-2 mb-4">
                            <FaSearchAlt className="w-4 h-4 text-secondary" />
                            <h3 className="text-lg font-semibold text-secondary">
                                Filter Results
                            </h3>
                        </div>

                        {/* Preset Manager Section */}
                        {presetManager && (
                            <div className="flex  items-center gap-4 pt-4 border-t border-gray-600">
                                <div className="flex items-center justify-between">
                                    <h4 className="text-sm font-medium text-secondary">
                                        Filter<br></br>Presets
                                    </h4>
                                </div>
                                <PresetManager
                                    category={presetManager.category}
                                    currentFilters={
                                        presetManager.currentFilters
                                    }
                                    currentSort={presetManager.currentSort}
                                    onLoadPreset={presetManager.onLoadPreset}
                                    userTenantId={presetManager.userTenantId!}
                                    activeTenant={presetManager.activeTenant}
                                />
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-gray-600">
                            {fields.map((field) => (
                                <div key={field.name}>
                                    {field.type === "date" ? (
                                        <InputDate
                                            name={field.name}
                                            label={field.label}
                                            placeholder={
                                                field.placeholder ||
                                                `Filter by ${field.label.toLowerCase()}...`
                                            }
                                            value={
                                                filters[field.name] || null
                                            }
                                            setValue={(value: any) =>
                                                handleFilterChange(
                                                    field.name,
                                                    value
                                                )
                                            }
                                        />
                                    ) : (
                                        <InputText
                                            name={field.name}
                                            label={field.label}
                                            placeholder={
                                                field.placeholder ||
                                                `Filter by ${field.label.toLowerCase()}...`
                                            }
                                            value={
                                                filters[field.name] || ""
                                            }
                                            setValue={(value: any) =>
                                                handleFilterChange(
                                                    field.name,
                                                    value
                                                )
                                            }
                                            validation={
                                                "textAllowEmptyString"
                                            }
                                            type={field.type || "text"}
                                        />
                                    )}
                                </div>
                            ))}

                            {/* Render custom filters */}
                            {renderCustomFilters &&
                                renderCustomFilters(
                                    handleFilterChange,
                                    filters
                                )}
                        </div>

                        <div className="flex justify-between items-center pt-4 border-t border-gray-600">
                            <span className="text-sm text-secondary">
                                {hasActiveFilters
                                    ? `${
                                          Object.values(filters).filter(
                                              (v) => v && v.toString().trim()
                                          ).length
                                      } filter(s) active`
                                    : "No filters applied"}
                            </span>

                            <div className="flex gap-2">
                                <SolidButton
                                    color="light"
                                    size="sm"
                                    onClick={handleClearFilters}
                                    disabled={!hasActiveFilters}
                                >
                                    Clear All
                                </SolidButton>
                                <SolidButton
                                    color="blue"
                                    size="sm"
                                    onClick={toggleExpanded}
                                >
                                    Done
                                </SolidButton>
                            </div>
                        </div>
                    </div>
                </Card>
            )}
        </div>
    );
}

export { DataFilter };
