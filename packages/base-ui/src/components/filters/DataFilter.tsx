"use client";

import { useState, useMemo } from "react";
import { FaFilter } from "@react-icons/all-files/fa/FaFilter";
import { FaTimes as FaTimesAlt } from "@react-icons/all-files/fa/FaTimes";
import { FaSearch as FaSearchAlt } from "@react-icons/all-files/fa/FaSearch";
import { Card } from "../ui/card";
import InputText from "@moix197/forms/src/components/InputText";
import InputDate from "@moix197/forms/src/components/InputDate";
import { SolidButton } from "../buttons/GeneralButtons";
import { PresetManager } from "./PresetManager";
import type { CurrentFilters, FilterPreset } from "./PresetManager";
import type { DataRecord } from "@moix197/helpers";
import { useDeferredCommit } from "@moix197/dashboard";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";

interface FilterField {
    name: string;
    /** Unset for a bare-path column; then `placeholder` must be given. */
    label?: string;
    /** `"date"` renders a date input; any other value is the text input's `type`. */
    type?: string;
    placeholder?: string;
    validation?: string;
    children?: React.ReactNode;
}

/** `label.toLowerCase()`; like the direct call, an unset label throws. */
function lowerCaseLabel(label: string | undefined): string {
    if (label === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'toLowerCase')");
    }
    return label.toLowerCase();
}

interface PresetManagerConfig {
    category: string;
    currentFilters: CurrentFilters;
    currentSort: { field: string; order: "asc" | "desc" };
    onLoadPreset: (preset: FilterPreset) => void;
    userTenantId?: string;
    activeTenant?: DataRecord | null;
}

interface DataFilterProps {
    fields: FilterField[];
    /**
     * Applied filters — the URL-derived value from the parent (via `useUrlState`).
     * Used for the active-filter count badge and preset indicators.
     * Inputs read from the local draft buffer, not this prop directly.
     */
    filters: DataRecord;
    /**
     * Called with the full draft filters when the user clicks "Search" or
     * presses Enter while focused in a text input.  The parent is responsible
     * for writing this value to the URL (e.g. via `url.applyBulk`).
     * Replaces the old per-keystroke `onFilterChange` callback.
     */
    onApply: (filters: DataRecord) => void;
    onClearFilters: () => void;
    /**
     * Optional. When true, the Search button shows a spinner and is disabled.
     * The parent supplies this — typically wired to a data-fetch loading flag
     * (e.g. `DashboardDataContext.isLoading`) so the user sees feedback while
     * the apply-triggered fetch is in flight.
     */
    isApplying?: boolean;
    className?: string;
    children?: React.ReactNode;
    presetManager?: PresetManagerConfig;
    renderCustomFilters?: (
        handleFilterChange: (name: string, value: unknown) => void,
        filters: DataRecord
    ) => React.ReactNode;
}

function DataFilter({
    fields,
    filters,
    onApply,
    onClearFilters,
    className = "",
    children,
    presetManager,
    renderCustomFilters,
    isApplying = false,
}: DataFilterProps) {
    const [isExpanded, setIsExpanded] = useState(false);
    const { locale } = useLocale();

    // Local draft buffer — inputs read from `draft`; Search/Enter commits to URL.
    const { draft, setDraft, commit } = useDeferredCommit(filters, onApply);

    const hasActiveFilters = useMemo(() => {
        return Object.values(filters).some(
            (value) => value && value.toString().trim() !== ""
        );
    }, [filters]);

    const handleFilterChange = (fieldName: string, value: unknown) => {
        setDraft({ ...draft, [fieldName]: value });
    };

    const handleClearFilters = () => {
        onClearFilters();
    };

    const toggleExpanded = () => {
        setIsExpanded(!isExpanded);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter") {
            commit();
        }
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
                        {isExpanded ? (
                            <FaTimesAlt className="w-4 h-4" />
                        ) : (
                            <FaFilter className="w-4 h-4" />
                        )}
                        <span>
                            {isExpanded
                                ? uiStrings.filters.closeFilters[locale]
                                : uiStrings.filters.filters[locale]}
                        </span>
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
                            <span>{uiStrings.common.clear[locale]}</span>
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
                                {uiStrings.filters.filterResults[locale]}
                            </h3>
                        </div>

                        {/* Preset Manager Section */}
                        {presetManager && (
                            <div className="flex  items-center gap-4 pt-4 border-t border-gray-600">
                                <div className="flex items-center justify-between">
                                    <h4 className="text-sm font-medium text-secondary">
                                        {uiStrings.filters.filterPresets[locale]}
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
                                <div key={field.name} onKeyDown={field.type !== "date" ? handleKeyDown : undefined}>
                                    {field.type === "date" ? (
                                        <InputDate
                                            name={field.name}
                                            label={field.label}
                                            placeholder={
                                                field.placeholder ||
                                                interpolate(uiStrings.filters.filterByField[locale], { field: lowerCaseLabel(field.label) })
                                            }
                                            value={
                                                draft[field.name] || null
                                            }
                                            setValue={(value: unknown) =>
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
                                                interpolate(uiStrings.filters.filterByField[locale], { field: lowerCaseLabel(field.label) })
                                            }
                                            value={
                                                draft[field.name] || ""
                                            }
                                            setValue={(value: unknown) =>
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

                            {/* Render custom filters — draft and handleFilterChange for in-progress edits */}
                            {renderCustomFilters &&
                                renderCustomFilters(
                                    handleFilterChange,
                                    draft
                                )}
                        </div>

                        <div className="flex justify-between items-center pt-4 border-t border-gray-600">
                            <span className="text-sm text-secondary">
                                {hasActiveFilters
                                    ? interpolate(uiStrings.filters.activeFiltersCount[locale], {
                                          count: Object.values(filters).filter(
                                              (v) => v && v.toString().trim()
                                          ).length,
                                      })
                                    : uiStrings.forms.noFiltersApplied[locale]}
                            </span>

                            <div className="flex gap-2">
                                <SolidButton
                                    color="light"
                                    size="sm"
                                    onClick={handleClearFilters}
                                    disabled={!hasActiveFilters}
                                >
                                    {uiStrings.common.clearAll[locale]}
                                </SolidButton>
                                <SolidButton
                                    color="blue"
                                    size="sm"
                                    onClick={commit}
                                    isLoading={isApplying}
                                >
                                    {uiStrings.common.search[locale]}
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
