"use client";

import React from "react";
import type { DataModelField, BulkRowValidationResult } from "@moix197/helpers";
import { uiStrings, useLocale } from "@moix197/i18n";

interface PreviewTableProps {
    rows: Record<string, unknown>[];
    columns: readonly DataModelField[];
    validationResults: (BulkRowValidationResult | null)[];
    /** CSV headers that did not match any config field (shown as ignored columns). */
    unrecognizedHeaders?: string[];
}

/**
 * Purely presentational read-only table for bulk-create preview.
 * Renders error indicators per row when validationResults[rowIndex] has errors.
 * No business logic — accepts data and validation state as props only.
 */
export function PreviewTable({
    rows,
    columns,
    validationResults,
    unrecognizedHeaders = [],
}: PreviewTableProps) {
    const { locale } = useLocale();

    if (rows.length === 0) return null;

    return (
        <div className="overflow-x-auto rounded border border-gray-hover mt-4">
            <table className="w-full text-xs text-left">
                <thead>
                    <tr className="bg-primary border-b border-gray-hover">
                        <th className="px-3 py-2 text-gray-400 font-medium w-10">#</th>
                        <th className="px-3 py-2 text-gray-400 font-medium w-16">{uiStrings.status.status[locale]}</th>
                        {columns.map((col) => (
                            <th
                                key={col.name}
                                className="px-3 py-2 text-gray-400 font-medium whitespace-nowrap"
                            >
                                {col.label ?? col.name}
                                {col.required && (
                                    <span className="ml-1 text-red-400" aria-label={uiStrings.forms.required[locale]}>
                                        *
                                    </span>
                                )}
                            </th>
                        ))}
                        {unrecognizedHeaders.map((header) => (
                            <th
                                key={`unrecognized-${header}`}
                                className="px-3 py-2 text-yellow-500 font-medium whitespace-nowrap"
                                title={uiStrings.creation.unrecognizedColumnTitle[locale]}
                            >
                                {header}
                                <span
                                    className="ml-1 text-yellow-500 text-xs"
                                    aria-label={uiStrings.creation.unrecognizedColumnAriaLabel[locale]}
                                >
                                    ({uiStrings.status.unrecognized[locale]})
                                </span>
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row, index) => {
                        const validation = validationResults[index];
                        const hasErrors =
                            validation && !validation.isValid && Object.keys(validation.errors).length > 0;

                        return (
                            <tr
                                key={index}
                                className={`border-b border-gray-hover last:border-0 ${
                                    hasErrors ? "bg-red-950/20" : "bg-primary"
                                }`}
                            >
                                <td className="px-3 py-2 text-gray-500">{index + 1}</td>
                                <td className="px-3 py-2">
                                    {hasErrors ? (
                                        <span
                                            className="inline-flex items-center px-1.5 py-0.5 rounded text-red-400 bg-red-900/30 text-xs font-medium"
                                            title={Object.values(validation.errors).join("; ")}
                                        >
                                            {uiStrings.status.error[locale]}
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-green-400 bg-green-900/30 text-xs font-medium">
                                            {uiStrings.status.ok[locale]}
                                        </span>
                                    )}
                                </td>
                                {columns.map((col) => {
                                    const fieldError = validation?.errors?.[col.name];
                                    const cellValue = row[col.name];
                                    return (
                                        <td
                                            key={col.name}
                                            className={`px-3 py-2 ${
                                                fieldError ? "text-red-400" : "text-gray-200"
                                            }`}
                                        >
                                            {fieldError ? (
                                                <span
                                                    className="flex flex-col gap-0.5"
                                                    title={fieldError}
                                                >
                                                    <span className="line-through opacity-50">
                                                        {cellValue !== undefined && cellValue !== null
                                                            ? typeof cellValue === "object" && cellValue !== null ? JSON.stringify(cellValue) : String(cellValue)
                                                            : "—"}
                                                    </span>
                                                    <span className="text-red-400 text-xs">
                                                        {fieldError}
                                                    </span>
                                                </span>
                                            ) : (
                                                <span>
                                                    {cellValue !== undefined && cellValue !== null
                                                        ? typeof cellValue === "object" && cellValue !== null ? JSON.stringify(cellValue) : String(cellValue)
                                                        : "—"}
                                                </span>
                                            )}
                                        </td>
                                    );
                                })}
                                {unrecognizedHeaders.map((header) => (
                                    <td key={`unrecognized-${header}`} className="px-3 py-2 text-yellow-500 opacity-50">
                                        {row[header] !== undefined ? String(row[header]) : "—"}
                                    </td>
                                ))}
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
