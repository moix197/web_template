"use client";

import React, { useState, useContext } from "react";
import { useParams } from "next/navigation";
import { postCall, SectionBorder } from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { useNotificationActions } from "@moix197/notifications";
import { validateBulkRow, type BulkRowValidationResult } from "@moix197/helpers";
import { PreviewTable } from "./PreviewTable";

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

    const [jsonInput, setJsonInput] = useState("");
    const [parseError, setParseError] = useState<string | null>(null);
    const [rows, setRows] = useState<Record<string, unknown>[]>([]);
    const [validationResults, setValidationResults] = useState<(BulkRowValidationResult | null)[]>([]);
    const [isPreviewing, setIsPreviewing] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitResponse, setSubmitResponse] = useState<BulkCreateResponse | null>(null);

    const categoryConfig = config?.[category];
    const formFields = categoryConfig?.forms?.create?.values ?? [];
    const singularName = categoryConfig?.data?.singularName ?? category;
    const pluralName = categoryConfig?.data?.pluralName ?? category;

    function handlePreview() {
        setParseError(null);
        setSubmitResponse(null);

        let parsed: unknown;
        try {
            parsed = JSON.parse(jsonInput.trim());
        } catch {
            setParseError("Invalid JSON. Please paste a valid JSON array.");
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        if (!Array.isArray(parsed)) {
            setParseError("JSON must be an array (e.g. [{...}, {...}]).");
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        if (parsed.length === 0) {
            setParseError("The array is empty. Add at least one item.");
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        const hasNonObject = parsed.some(
            (el) => el === null || typeof el !== "object" || Array.isArray(el),
        );
        if (hasNonObject) {
            setParseError("Every element in the array must be a plain object ({...}).");
            setRows([]);
            setValidationResults([]);
            setIsPreviewing(false);
            return;
        }

        const parsedRows = parsed as Record<string, unknown>[];
        const results = parsedRows.map((row, index) =>
            validateBulkRow(row, formFields, index),
        );

        setRows(parsedRows);
        setValidationResults(results);
        setIsPreviewing(true);
    }

    async function handleSubmit() {
        if (rows.length === 0 || rows.length > MAX_ROWS) return;

        setIsSubmitting(true);
        try {
            const result = await postCall("/api/bulkCreate", {
                category,
                activeTenant: activeTenant ?? null,
                items: rows,
            }) as BulkCreateResponse;

            setSubmitResponse(result);

            if (result?.err) {
                showNotification({ err: true, message: result.message ?? "Bulk create failed." });
            } else {
                showNotification({
                    err: false,
                    message: `Bulk create complete: ${result.succeeded ?? 0} created, ${result.failed ?? 0} failed.`,
                });
            }
        } catch {
            const fallback: BulkCreateResponse = {
                results: [],
                succeeded: 0,
                failed: rows.length,
                err: true,
                message: "Unexpected error during submission.",
            };
            setSubmitResponse(fallback);
            showNotification({ err: true, message: fallback.message! });
        } finally {
            setIsSubmitting(false);
        }
    }

    const isSubmitDisabled =
        !isPreviewing || rows.length === 0 || rows.length > MAX_ROWS || isSubmitting;

    const categoryListUrl = `/dashboard/${tenantSlug}/${category}`;

    return (
        <SectionBorder>
            <div className="flex flex-col gap-6">
                {/* Header */}
                <div>
                    <h1 className="text-lg font-semibold text-gray-100">
                        Bulk Create {pluralName}
                    </h1>
                    <p className="text-sm text-gray-400 mt-1">
                        Paste a JSON array of {pluralName} below. Maximum {MAX_ROWS} items per
                        submission.
                    </p>
                </div>

                {/* JSON input area */}
                <div className="flex flex-col gap-2">
                    <label
                        htmlFor="bulk-json-input"
                        className="text-sm font-medium text-gray-300"
                    >
                        JSON Input
                    </label>
                    <textarea
                        id="bulk-json-input"
                        aria-label="JSON array input for bulk creation"
                        value={jsonInput}
                        onChange={(e) => {
                            setJsonInput(e.target.value);
                            setIsPreviewing(false);
                            setParseError(null);
                            setSubmitResponse(null);
                        }}
                        disabled={isSubmitting}
                        rows={10}
                        placeholder={`[\n  {\n    "displayName": "Alice",\n    "email": "alice@example.com"\n  }\n]`}
                        className="w-full rounded border border-gray-hover bg-primary text-gray-200 text-xs font-mono p-3 focus:outline-none focus:ring-1 focus:ring-third-dark resize-y disabled:opacity-60"
                    />
                    {parseError && (
                        <p role="alert" className="text-red-400 text-xs mt-1">
                            {parseError}
                        </p>
                    )}
                </div>

                {/* Row count guard warning */}
                {rows.length > MAX_ROWS && (
                    <p role="alert" className="text-red-400 text-xs">
                        Too many items ({rows.length}). Maximum allowed is {MAX_ROWS}.
                    </p>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap gap-3">
                    <SolidButton
                        className="w-auto"
                        onClick={handlePreview}
                        disabled={!jsonInput.trim() || isSubmitting}
                    >
                        Preview
                    </SolidButton>

                    <SolidButton
                        className="w-auto"
                        onClick={handleSubmit}
                        disabled={isSubmitDisabled}
                        isLoading={isSubmitting}
                    >
                        Submit {rows.length > 0 ? `(${rows.length} items)` : ""}
                    </SolidButton>
                </div>

                {/* Preview table */}
                {isPreviewing && rows.length > 0 && rows.length <= MAX_ROWS && (
                    <div>
                        <p className="text-sm text-gray-400 mb-2">
                            Preview — {rows.length} row{rows.length !== 1 ? "s" : ""} parsed.
                            Rows with errors will still be submitted; the server is
                            authoritative.
                        </p>
                        <PreviewTable
                            rows={rows}
                            columns={formFields}
                            validationResults={validationResults}
                        />
                    </div>
                )}

                {/* Server error block */}
                {submitResponse?.err && (
                    <div
                        role="alert"
                        className="rounded border border-red-500 bg-red-900/20 px-4 py-3 text-sm text-red-300"
                    >
                        {submitResponse.message ?? "Bulk create failed."}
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
    singularName,
    pluralName,
    categoryListUrl,
}: ResultsPanelProps) {
    return (
        <div className="flex flex-col gap-4 border border-gray-hover rounded p-4 bg-primary">
            {/* Summary */}
            <div className="flex flex-wrap gap-4 items-center">
                <span className="text-sm font-medium text-gray-200">
                    Results:
                </span>
                <span className="px-2 py-1 rounded text-green-400 bg-green-900/30 text-xs font-medium">
                    {response.succeeded} created
                </span>
                {response.failed > 0 && (
                    <span className="px-2 py-1 rounded text-red-400 bg-red-900/30 text-xs font-medium">
                        {response.failed} failed
                    </span>
                )}
                <SolidButton
                    href={categoryListUrl}
                    className="w-auto ml-auto"
                    aria-label={`Go to ${pluralName} list`}
                >
                    Go to {pluralName}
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
                                Row {item.index + 1}:
                            </span>
                            {item.success ? (
                                <span>
                                    Created{" "}
                                    <span className="font-mono text-gray-400">
                                        {item.id ?? ""}
                                    </span>
                                </span>
                            ) : (
                                <span>{item.error ?? `Failed to create ${singularName}.`}</span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
