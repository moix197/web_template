"use client";

import React, { useRef, useState, useContext } from "react";
import Papa from "papaparse";
import { useParams } from "next/navigation";
import { postCall, SectionBorder } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { useNotificationActions } from "@moix197/notifications";
import {
    validateBulkRow,
    csvToRows,
    generateExampleRows,
    generateJsonSkeleton,
    generateCsvTemplate,
    type BulkRowValidationResult,
} from "@moix197/helpers";
import { PreviewTable } from "./PreviewTable";
import { requireCreateFields } from "@moix197/forms";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";

const MAX_ROWS = 100;

interface BulkCreateResult {
    index: number;
    success: boolean;
    id?: string;
    error?: string;
}

interface BulkCreateResponse {
    results: BulkCreateResult[];
    succeeded: number;
    failed: number;
    err?: boolean;
    message?: string;
}

/**
 * Owns all state for the bulk-create flow:
 *   1. Raw JSON textarea input
 *   2. Parsed rows + per-row validation state (preview)
 *   3. Submission to /api/bulkCreate
 *   4. Inline results display with per-row status badges
 */
export function BulkCreateForm() {
    const { category, tenantSlug } = useParams() as {
        category: string;
        tenantSlug: string;
    };
    const { config } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    // "json" | "csv" — selecting one mode clears the other's input
    const [inputMode, setInputMode] = useState<"json" | "csv">("json");

    const [jsonInput, setJsonInput] = useState("");
    const [csvFileName, setCsvFileName] = useState<string | null>(null);
    const [unrecognizedHeaders, setUnrecognizedHeaders] = useState<string[]>([]);
    const csvFileRef = useRef<HTMLInputElement>(null);

    const [parseError, setParseError] = useState<string | null>(null);
    const [rows, setRows] = useState<Record<string, unknown>[]>([]);
    const [validationResults, setValidationResults] = useState<(BulkRowValidationResult | null)[]>([]);
    const [isPreviewing, setIsPreviewing] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitResponse, setSubmitResponse] = useState<BulkCreateResponse | null>(null);

    const categoryConfig = config?.[category];
    const formFields = requireCreateFields(categoryConfig?.forms?.create?.values) ?? [];
    const singularName = categoryConfig?.data?.singularName ?? category;
    const pluralName = categoryConfig?.data?.pluralName ?? category;

    /** Populate the textarea with 3 realistic example rows and trigger preview. */
    function handleShowExample() {
        const exampleRows = generateExampleRows(formFields, 3);
        const json = JSON.stringify(exampleRows, null, 2);
        setJsonInput(json);
        setInputMode("json");
        setParseError(null);
        setSubmitResponse(null);
        applyParsedRows(exampleRows);
    }

    /** Generate and download a CSV template file for this category. */
    function handleDownloadCsvTemplate() {
        const csv = generateCsvTemplate(formFields, 3);
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${category}-bulk-template.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
    }

    /** Shared pipeline: validate parsed rows and show preview. */
    function applyParsedRows(parsedRows: Record<string, unknown>[]) {
        if (parsedRows.length === 0) {
            setParseError(uiStrings.creation.noDataRows[locale]);
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }
        const results = parsedRows.map((row, index) =>
            validateBulkRow(row, formFields, index),
        );
        setRows(parsedRows);
        setValidationResults(results);
        setIsPreviewing(true);
    }

    function handlePreview() {
        setParseError(null);
        setSubmitResponse(null);

        let parsed: unknown;
        try {
            parsed = JSON.parse(jsonInput.trim());
        } catch {
            setParseError(uiStrings.creation.invalidJsonArray[locale]);
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        if (!Array.isArray(parsed)) {
            setParseError(uiStrings.creation.invalidJsonMustBeArray[locale]);
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        if (parsed.length === 0) {
            setParseError(uiStrings.creation.arrayEmpty[locale]);
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        const hasNonObject = parsed.some(
            (el: unknown) => el === null || typeof el !== "object" || Array.isArray(el),
        );
        if (hasNonObject) {
            setParseError(uiStrings.creation.everyElementMustBeObject[locale]);
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        // Every element was just checked to be a non-null, non-array object.
        const parsedRows = parsed as Record<string, unknown>[];
        applyParsedRows(parsedRows);
    }

    function handleCsvChange(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;

        // Switch to CSV mode and clear JSON input
        setInputMode("csv");
        setJsonInput("");
        setParseError(null);
        setSubmitResponse(null);
        setRows([]);
        setValidationResults([]);
        setIsPreviewing(false);
        setUnrecognizedHeaders([]);
        setCsvFileName(file.name);

        const knownFieldKeys = new Set<string>(formFields.map((f: { name: string }) => f.name));

        Papa.parse<Record<string, string>>(file, {
            header: true,
            skipEmptyLines: true,
            complete(result) {
                if (result.errors.length > 0) {
                    setParseError(
                        interpolate(uiStrings.creation.csvParseError[locale], { message: result.errors[0]?.message }),
                    );
                    setCsvFileName(null);
                    return;
                }

                const { rows: csvRows, unrecognizedHeaders: unknownHeaders } =
                    csvToRows(result.data, result.meta, knownFieldKeys);

                setUnrecognizedHeaders(unknownHeaders);
                applyParsedRows(csvRows);
            },
        });
    }

    function handleSwitchToJson() {
        setInputMode("json");
        setCsvFileName(null);
        setUnrecognizedHeaders([]);
        setRows([]);
        setValidationResults([]);
        setIsPreviewing(false);
        setParseError(null);
        setSubmitResponse(null);
        // Reset the file input so the same file can be re-selected later
        if (csvFileRef.current) csvFileRef.current.value = "";
    }

    function coerceMultiSelectFields(
        items: Record<string, unknown>[],
    ): Record<string, unknown>[] {
        const multiFieldNames = new Set<string>(
            formFields
                .filter(
                    (f: { type?: string }) =>
                        f.type === "multiSearchableSelect" ||
                        f.type === "multiValue",
                )
                .map((f: { name: string }) => f.name),
        );
        if (multiFieldNames.size === 0) return items;

        return items.map((row) => {
            const coerced = { ...row };
            for (const key of multiFieldNames) {
                const val = coerced[key];
                if (typeof val === "string" && val.length > 0) {
                    coerced[key] = val.split("|").map((s) => s.trim());
                } else if (typeof val === "string" && val.length === 0) {
                    coerced[key] = [];
                }
            }
            return coerced;
        });
    }

    async function handleSubmit() {
        if (rows.length === 0 || rows.length > MAX_ROWS) return;

        setIsSubmitting(true);
        try {
            // Unchecked: the body is server JSON. Error bodies are `{ err: true, message }`
            // and are shown from `err` before the success-only fields are read.
            const result = await postCall("/api/bulkCreate", {
                category,
                activeTenant: activeTenant ?? null,
                items: coerceMultiSelectFields(rows),
            }) as BulkCreateResponse;

            setSubmitResponse(result);

            if (result?.err) {
                showNotification({ err: true, message: result.message ?? uiStrings.creation.bulkCreateFailed[locale] });
            } else {
                showNotification({
                    err: false,
                    message: interpolate(uiStrings.creation.bulkCreateComplete[locale], {
                        succeeded: result.succeeded ?? 0,
                        failed: result.failed ?? 0,
                    }),
                });
            }
        } catch {
            const message = uiStrings.creation.unexpectedError[locale];
            const fallback: BulkCreateResponse = {
                results: [],
                succeeded: 0,
                failed: rows.length,
                err: true,
                message,
            };
            setSubmitResponse(fallback);
            showNotification({ err: true, message });
        } finally {
            setIsSubmitting(false);
        }
    }

    const isSubmitDisabled =
        !isPreviewing || rows.length === 0 || rows.length > MAX_ROWS || isSubmitting;

    const isPreviewDisabled =
        inputMode === "json"
            ? !jsonInput.trim() || isSubmitting
            : !csvFileName || isSubmitting;

    const categoryListUrl = `/dashboard/${tenantSlug}/${category}`;

    return (
        <SectionBorder>
            <div className="flex flex-col gap-6">
                {/* Header */}
                <div>
                    <h1 className="text-lg font-semibold text-gray-100">
                        {interpolate(uiStrings.creation.bulkCreateTitle[locale], { pluralName })}
                    </h1>
                    <p className="text-sm text-gray-400 mt-1">
                        {interpolate(uiStrings.creation.bulkCreateSubtitle[locale], { pluralName, max: MAX_ROWS })}
                    </p>
                </div>

                {/* CSV upload — shown when not in JSON mode */}
                {inputMode === "csv" ? (
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                            <label className="text-sm font-medium text-gray-300">
                                {uiStrings.creation.csvFile[locale]}
                            </label>
                            <SolidButton
                                className="w-auto text-xs"
                                onClick={handleSwitchToJson}
                                disabled={isSubmitting}
                            >
                                {uiStrings.creation.switchToJson[locale]}
                            </SolidButton>
                        </div>

                        {csvFileName ? (
                            <div className="flex items-center gap-3 rounded border border-gray-hover bg-primary px-3 py-2">
                                <span className="text-sm text-gray-200 truncate">
                                    {csvFileName}
                                </span>
                                <SolidButton
                                    className="w-auto text-xs shrink-0"
                                    onClick={handleSwitchToJson}
                                    disabled={isSubmitting}
                                >
                                    {uiStrings.common.remove[locale]}
                                </SolidButton>
                            </div>
                        ) : (
                            <label
                                htmlFor="bulk-csv-input"
                                className="flex items-center justify-center rounded border border-dashed border-gray-hover bg-primary px-4 py-6 cursor-pointer hover:border-third-dark transition-colors"
                            >
                                <span className="text-sm text-gray-400">
                                    {uiStrings.creation.clickToSelectCsv[locale]}
                                </span>
                                <input
                                    id="bulk-csv-input"
                                    ref={csvFileRef}
                                    type="file"
                                    accept=".csv"
                                    onChange={handleCsvChange}
                                    disabled={isSubmitting}
                                    className="sr-only"
                                />
                            </label>
                        )}

                        {unrecognizedHeaders.length > 0 && (
                            <p role="status" className="text-yellow-400 text-xs">
                                {uiStrings.creation.unrecognizedColumns[locale]}{" "}
                                {unrecognizedHeaders.join(", ")}
                            </p>
                        )}

                        {parseError && (
                            <p role="alert" className="text-red-400 text-xs mt-1">
                                {parseError}
                            </p>
                        )}
                    </div>
                ) : (
                    /* JSON input area */
                    <div className="flex flex-col gap-2">
                        {/* Template helper buttons */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <SolidButton
                                className="w-full sm:w-auto text-xs"
                                onClick={handleShowExample}
                                disabled={isSubmitting}
                                aria-label={uiStrings.creation.showJsonExampleAriaLabel[locale]}
                            >
                                {uiStrings.creation.showJsonExample[locale]}
                            </SolidButton>
                            <div className="flex flex-col sm:flex-row gap-2 sm:ml-auto">
                                <SolidButton
                                    className="w-full sm:w-auto text-xs"
                                    onClick={() => csvFileRef.current?.click()}
                                    disabled={isSubmitting}
                                    aria-label={uiStrings.creation.uploadCsvAriaLabel[locale]}
                                >
                                    {uiStrings.creation.uploadCsv[locale]}
                                </SolidButton>
                                <input
                                    ref={csvFileRef}
                                    type="file"
                                    accept=".csv"
                                    onChange={handleCsvChange}
                                    disabled={isSubmitting}
                                    className="sr-only"
                                />
                                <SolidButton
                                    className="w-full sm:w-auto text-xs"
                                    onClick={handleDownloadCsvTemplate}
                                    disabled={isSubmitting}
                                    aria-label={uiStrings.creation.downloadCsvTemplateAriaLabel[locale]}
                                >
                                    {uiStrings.creation.downloadCsvTemplate[locale]}
                                </SolidButton>
                            </div>
                        </div>

                        <label
                            htmlFor="bulk-json-input"
                            className="text-sm font-medium text-gray-300"
                        >
                            {uiStrings.creation.jsonInput[locale]}
                        </label>
                        <textarea
                            id="bulk-json-input"
                            aria-label={uiStrings.creation.jsonInputAriaLabel[locale]}
                            value={jsonInput}
                            onChange={(e) => {
                                setJsonInput(e.target.value);
                                setIsPreviewing(false);
                                setParseError(null);
                                setSubmitResponse(null);
                            }}
                            disabled={isSubmitting}
                            rows={10}
                            placeholder={generateJsonSkeleton(formFields)}
                            className="w-full rounded border border-gray-hover bg-primary text-gray-200 text-xs font-mono p-3 focus:outline-none focus:ring-1 focus:ring-third-dark resize-y disabled:opacity-60"
                        />
                        {parseError && (
                            <p role="alert" className="text-red-400 text-xs mt-1">
                                {parseError}
                            </p>
                        )}
                    </div>
                )}

                {/* Row count guard warning */}
                {rows.length > MAX_ROWS && (
                    <p role="alert" className="text-red-400 text-xs">
                        {interpolate(uiStrings.creation.tooManyItems[locale], { count: rows.length, max: MAX_ROWS })}
                    </p>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap gap-3">
                    {inputMode === "json" && (
                        <SolidButton
                            className="w-auto"
                            onClick={handlePreview}
                            disabled={isPreviewDisabled}
                        >
                            {uiStrings.creation.preview[locale]}
                        </SolidButton>
                    )}

                    <SolidButton
                        className="w-auto"
                        onClick={handleSubmit}
                        disabled={isSubmitDisabled}
                        isLoading={isSubmitting}
                    >
                        {rows.length > 0
                            ? interpolate(uiStrings.creation.submitWithCount[locale], { count: rows.length })
                            : uiStrings.creation.submit[locale]}
                    </SolidButton>
                </div>

                {/* Preview table */}
                {isPreviewing && rows.length > 0 && rows.length <= MAX_ROWS && (
                    <div>
                        <p className="text-sm text-gray-400 mb-2">
                            {interpolate(uiStrings.creation.previewParsedRows[locale], {
                                count: rows.length,
                                plural: rows.length !== 1 ? "s" : "",
                            })}
                        </p>
                        <PreviewTable
                            rows={rows}
                            columns={formFields}
                            validationResults={validationResults}
                            unrecognizedHeaders={unrecognizedHeaders}
                        />
                    </div>
                )}

                {/* Server error block */}
                {submitResponse?.err && (
                    <div
                        role="alert"
                        className="rounded border border-red-500 bg-red-900/20 px-4 py-3 text-sm text-red-300"
                    >
                        {submitResponse.message ?? uiStrings.creation.bulkCreateFailed[locale]}
                    </div>
                )}

                {/* Results panel */}
                {submitResponse && !submitResponse.err && (
                    <ResultsPanel
                        response={submitResponse}
                        singularName={singularName}
                        categoryListUrl={categoryListUrl}
                        pluralName={pluralName}
                    />
                )}
            </div>
        </SectionBorder>
    );
}

interface ResultsPanelProps {
    response: BulkCreateResponse;
    singularName: string;
    pluralName: string;
    categoryListUrl: string;
}

function ResultsPanel({
    response,
    pluralName,
    categoryListUrl,
}: ResultsPanelProps) {
    const { locale } = useLocale();
    return (
        <div className="flex flex-col gap-4 border border-gray-hover rounded p-4 bg-primary">
            {/* Summary */}
            <div className="flex flex-wrap gap-4 items-center">
                <span className="text-sm font-medium text-gray-200">
                    {uiStrings.creation.results[locale]}
                </span>
                <span className="px-2 py-1 rounded text-green-400 bg-green-900/30 text-xs font-medium">
                    {response.succeeded} {uiStrings.creation.created[locale]}
                </span>
                {response.failed > 0 && (
                    <span className="px-2 py-1 rounded text-red-400 bg-red-900/30 text-xs font-medium">
                        {response.failed} {uiStrings.creation.failed[locale]}
                    </span>
                )}
                <SolidButton
                    href={categoryListUrl}
                    className="w-auto ml-auto"
                    aria-label={`Go to ${pluralName} list`}
                >
                    {interpolate(uiStrings.creation.goTo[locale], { pluralName })}
                </SolidButton>
            </div>

            {/* Per-row result list */}
            {response.results.length > 0 && (
                <ul className="flex flex-col gap-1 max-h-64 overflow-y-auto">
                    {response.results.map((item) => (
                        <li
                            key={item.index}
                            className={`flex items-start gap-2 text-xs px-2 py-1 rounded ${
                                item.success
                                    ? "bg-green-900/20 text-green-300"
                                    : "bg-red-900/20 text-red-300"
                            }`}
                        >
                            <span className="font-medium shrink-0">
                                {interpolate(uiStrings.creation.row[locale], { n: item.index + 1 })}
                            </span>
                            {item.success ? (
                                <span>
                                    {uiStrings.creation.rowCreated[locale]}{" "}
                                    <span className="font-mono text-gray-400">
                                        {item.id ?? ""}
                                    </span>
                                </span>
                            ) : (
                                <span>{item.error ?? interpolate(uiStrings.creation.bulkCreateFailed[locale], {})}</span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
