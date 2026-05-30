"use client";

import { useRef, useState } from "react";
import {
    SolidButton,
    CategoryPageHeader,
    Label,
    Textarea,
    Checkbox,
    Badge,
    Card,
    CardHeader,
    CardContent,
    Input,
} from "@moix197/base-ui";
import { postCall } from "@moix197/base-ui/src/utils/helpers";
import { useNotificationActions } from "@moix197/notifications";
import { useTenantData } from "@moix197/workspaces";
import type { ImportResult, RecordResult, StepResult } from "@moix197/data-importer";
import { FaFileImport } from "@react-icons/all-files/fa/FaFileImport";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";

export default function ImportPage() {
    const { activeTenant } = useTenantData();
    const { showNotification } = useNotificationActions();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { locale } = useLocale();

    const [jsonText, setJsonText] = useState("");
    const [configKey, setConfigKey] = useState("");
    const [continueOnError, setContinueOnError] = useState(false);
    const [dryRun, setDryRun] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [result, setResult] = useState<ImportResult | null>(null);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => setJsonText((ev.target?.result as string) ?? "");
        reader.readAsText(file);
    };

    const handleSubmit = async () => {
        if (!activeTenant?._id) {
            showNotification({ err: true, message: uiStrings.import.noActiveTenant[locale] });
            return;
        }

        let records: unknown[];
        try {
            records = JSON.parse(jsonText);
            if (!Array.isArray(records)) throw new Error("Top-level value must be an array");
        } catch (e: any) {
            showNotification({
                err: true,
                message: interpolate(uiStrings.import.invalidJsonMessage[locale], { message: e.message }),
            });
            return;
        }

        setIsLoading(true);
        setResult(null);

        const res = await postCall("/api/import", {
            records,
            activeTenant: { _id: activeTenant._id },
            continueOnError,
            dryRun,
            ...(configKey.trim() ? { configKey: configKey.trim() } : {}),
        });

        setIsLoading(false);

        if (res?.err) {
            showNotification(res);
            return;
        }

        const importResult: ImportResult = res?.value;
        setResult(importResult);

        showNotification({
            err: importResult.errorCount > 0,
            message: dryRun
                ? interpolate(uiStrings.import.dryRunComplete[locale], { count: importResult.totalRecords })
                : interpolate(uiStrings.import.importComplete[locale], {
                      succeeded: importResult.successCount,
                      failed: importResult.errorCount,
                  }),
        });
    };

    return (
        <div className="p-6 max-w-5xl">
            <CategoryPageHeader icon={FaFileImport} title={uiStrings.import.dataImport[locale]} />
            <p className="text-sm text-gray-500 mb-6">
                {uiStrings.import.pasteOrUpload[locale]}
            </p>

            {/* Config key */}
            <div className="mb-4">
                <Label className="block mb-1">
                    {uiStrings.import.configKey[locale]}{" "}
                    <span className="text-gray-400 font-normal">({uiStrings.import.configKeyHelper[locale]})</span>
                </Label>
                <Input
                    placeholder="e.g. contacts, plans, addons, wedding_videography"
                    value={configKey}
                    onChange={(e) => setConfigKey(e.target.value)}
                    className="max-w-sm"
                />
            </div>

            {/* JSON input */}
            <div className="mb-4">
                <Label className="block mb-1">{uiStrings.import.jsonRecords[locale]}</Label>
                <Textarea
                    className="h-64 font-mono text-sm"
                    placeholder={'[\n  {\n    "contact": { "email": "...", "name": "..." },\n    "project": { "title": "..." }\n  }\n]'}
                    value={jsonText}
                    onChange={(e) => setJsonText(e.target.value)}
                />
            </div>

            {/* File upload */}
            <div className="mb-6">
                <Label className="block mb-1">{uiStrings.import.orUploadFile[locale]}</Label>
                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileChange}
                    className="text-sm text-gray-600"
                />
            </div>

            {/* Options */}
            <div className="flex gap-6 mb-6">
                <div className="flex items-center gap-2">
                    <Checkbox
                        id="dryRun"
                        checked={dryRun}
                        onCheckedChange={(v) => setDryRun(!!v)}
                    />
                    <Label htmlFor="dryRun" className="cursor-pointer text-sm">
                        <strong>{uiStrings.import.dryRun[locale]}</strong> — {uiStrings.import.dryRunDesc[locale]}
                    </Label>
                </div>
                <div className="flex items-center gap-2">
                    <Checkbox
                        id="continueOnError"
                        checked={continueOnError}
                        onCheckedChange={(v) => setContinueOnError(!!v)}
                    />
                    <Label htmlFor="continueOnError" className="cursor-pointer text-sm">
                        <strong>{uiStrings.import.continueOnError[locale]}</strong> — {uiStrings.import.continueOnErrorDesc[locale]}
                    </Label>
                </div>
            </div>

            <SolidButton onClick={handleSubmit} isLoading={isLoading}>
                {dryRun ? uiStrings.import.runDryRun[locale] : uiStrings.import.importData[locale]}
            </SolidButton>

            {/* Results */}
            {result && (
                <div className="mt-8">
                    <div className="flex gap-3 mb-4 items-center flex-wrap">
                        <span className="text-sm font-medium">Total: {result.totalRecords}</span>
                        <Badge color="success">✓ {result.successCount} succeeded</Badge>
                        {result.errorCount > 0 && (
                            <Badge color="failure">✗ {result.errorCount} failed</Badge>
                        )}
                        {dryRun && (
                            <Badge color="info">dry run — no changes made</Badge>
                        )}
                    </div>

                    <div className="space-y-4">
                        {result.results.map((record: RecordResult) => (
                            <RecordResultCard key={record.recordIndex} record={record} />
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

function RecordResultCard({ record }: { record: RecordResult }) {
    const [expanded, setExpanded] = useState(!record.success);

    return (
        <Card className={record.success ? "" : "border-red-300"}>
            <CardHeader
                className={`cursor-pointer py-3 px-4 flex-row items-center justify-between ${
                    record.success ? "bg-muted/30 hover:bg-muted/50" : "bg-red-50 hover:bg-red-100"
                }`}
                onClick={() => setExpanded((v) => !v)}
            >
                <span className="flex items-center gap-2 text-sm font-medium">
                    <Badge color={record.success ? "success" : "failure"}>
                        {record.success ? "✓" : "✗"}
                    </Badge>
                    Record #{record.recordIndex + 1}
                    {record.error && (
                        <span className="text-red-600 font-normal text-sm">— {record.error}</span>
                    )}
                </span>
                <span className="text-xs text-muted-foreground">{record.steps.length} steps</span>
            </CardHeader>

            {expanded && (
                <CardContent className="p-0">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-t border-gray-200 bg-white">
                                <th className="text-left px-4 py-2 font-medium text-gray-500">Step</th>
                                <th className="text-left px-4 py-2 font-medium text-gray-500">Category</th>
                                <th className="text-left px-4 py-2 font-medium text-gray-500">Action</th>
                                <th className="text-left px-4 py-2 font-medium text-gray-500">Result</th>
                                <th className="text-left px-4 py-2 font-medium text-gray-500">Detail</th>
                            </tr>
                        </thead>
                        <tbody>
                            {record.steps.map((step: StepResult, i: number) => (
                                <tr key={i} className="border-t border-gray-100">
                                    <td className="px-4 py-2 font-mono">{step.step}</td>
                                    <td className="px-4 py-2 text-gray-600">{step.category}</td>
                                    <td className="px-4 py-2 text-gray-600">{step.action}</td>
                                    <td className="px-4 py-2">
                                        {step.success ? (
                                            <Badge color="success">✓</Badge>
                                        ) : (
                                            <Badge color="failure">✗</Badge>
                                        )}
                                    </td>
                                    <td className="px-4 py-2 text-gray-500 text-xs">
                                        {step.error && <span className="text-red-600">{step.error}</span>}
                                        {step.found === true && <Badge color="info">found existing</Badge>}
                                        {step.found === false && step.success && <span>created</span>}
                                        {step.itemCount !== undefined && <span>{step.itemCount} items</span>}
                                        {step.createdId && !step.error && step.found === undefined && step.itemCount === undefined && (
                                            <span className="font-mono">{step.createdId}</span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </CardContent>
            )}
        </Card>
    );
}
