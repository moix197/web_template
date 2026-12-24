"use client";

import { useState } from "react";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";
import { FaFile } from "@react-icons/all-files/fa/FaFile";
import { FaImage } from "@react-icons/all-files/fa/FaImage";
import { FaFilePdf } from "@react-icons/all-files/fa/FaFilePdf";
import { FaFileWord } from "@react-icons/all-files/fa/FaFileWord";
import { FaFileExcel } from "@react-icons/all-files/fa/FaFileExcel";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { FaEye } from "@react-icons/all-files/fa/FaEye";
import { FaFileImport } from "@react-icons/all-files/fa/FaFileImport";
import {
    SolidButton,
    FilePreviewModal,
    useFileDownload,
    PDFExtractionModal,
    Label,
} from "@moix197/base-ui";
import { FileUploadButton } from "@moix197/base-ui";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import type { DataRecord } from "@moix197/helpers";
import type { FormSetter, ResolvedFieldDefOfType } from "../types";

/** A file the upload endpoint returned (what `FileUploadButton` reports). */
type UploadedFileRecord = DataRecord;

interface DocumentFileInputProps {
    value: {
        fileId?: string;
        name?: string;
        url?: string;
        mimeType?: string;
        size?: number;
        uploadedAt?: string;
    } | null;
    setValue: FormSetter;
    label?: string;
    required?: boolean;
    rootName: string; // e.g., "projects"
    parentId: string | undefined; // e.g., project._id
    documentFolder: string; // e.g., "contract"
    tenantId: string | undefined;
    allowedTypes?: readonly string[];
    // PDF Extraction props
    category?: string;
    fieldConfig?: Pick<ResolvedFieldDefOfType<"file">, "enablePdfExtraction">;
}

function DocumentFileInput({
    value,
    setValue,
    label,
    required = false,
    rootName,
    parentId,
    documentFolder,
    tenantId,
    allowedTypes,
    category,
    fieldConfig,
}: DocumentFileInputProps) {
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [isExtractionModalOpen, setIsExtractionModalOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const { downloadFile } = useFileDownload();
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    // Check if PDF extraction is enabled for this field
    // Backend handles everything - frontend just checks if feature is enabled and file exists
    const canExtractPdf =
        fieldConfig?.enablePdfExtraction === true &&
        !!value?.fileId &&
        !!parentId &&
        !!category;

    // Get file icon based on mime type
    const getFileIcon = (mimeType?: string) => {
        if (!mimeType) return <FaFile className="text-gray-500" size={20} />;

        if (mimeType.startsWith("image/"))
            return <FaImage className="text-blue-500" size={20} />;
        if (mimeType === "application/pdf")
            return <FaFilePdf className="text-red-500" size={20} />;
        if (mimeType.includes("word") || mimeType.includes("document"))
            return <FaFileWord className="text-blue-600" size={20} />;
        if (mimeType.includes("excel") || mimeType.includes("spreadsheet"))
            return <FaFileExcel className="text-green-600" size={20} />;

        return <FaFile className="text-gray-500" size={20} />;
    };

    // Format file size
    const formatFileSize = (bytes?: number) => {
        if (!bytes) return uiStrings.common.unknownSize[locale];
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    // Handle file upload completion
    const handleUploadComplete = (files?: UploadedFileRecord[]) => {
        const file = files?.[0]; // Only take first file for single document
        if (file) {
            setValue({
                fileId: file._id,
                name: file.name,
                url: file.url,
                mimeType: file.mimeType,
                size: file.size,
                uploadedAt: new Date().toISOString(),
            });

            // Show success notification
            showNotification({
                err: false,
                message: interpolate(uiStrings.files.fileUploadedSuccessfully[locale], { name: label || uiStrings.files.noFile[locale] }),
            });
        }
    };

    // Remove file
    const handleRemove = async () => {
        if (!value?.fileId) {
            setValue(null);
            return;
        }
        setIsLoading(true);

        try {
            // Import dynamically to avoid circular dependencies
            const { postCall } = await import("@moix197/base-ui");

            // Call delete endpoint - it handles both file AND documentReferences atomically
            const response = await postCall("/api/fileSystem/delete", {
                fileId: value.fileId,
                activeTenantId: tenantId,
            });

            const notice = notificationFromResponse(response);
            if (!notice.err) {
                // Only clear form on successful delete
                setValue(null);
                showNotification(notice); // Auto-detects success from response
            } else {
                showNotification(notice); // Auto-detects error from response
            }
        } catch (error) {
            console.error("Failed to delete document:", error);
            showNotification({
                err: true,
                message: uiStrings.files.failedToDeleteFile[locale],
            });
        }
        setIsLoading(false);
    };

    // Download file
    const handleDownload = () => {
        if (value?.url && value?.name) {
            downloadFile({
                url: value.url,
                filename: value.name,
            });
        }
    };

    return (
        <div>
            {label && (
                <Label className="text-secondary uppercase mb-2 block">
                    {label}
                    {required && <span className="text-red-500 ml-1">*</span>}
                </Label>
            )}

            {value?.fileId ? (
                // Show uploaded file
                <div className="flex items-center gap-3 p-4 bg-primary dark:bg-fourth rounded-lg border border-gray-200 dark:border-gray-700">
                    {/* File Icon */}
                    <div className="flex-shrink-0">
                        {getFileIcon(value.mimeType)}
                    </div>

                    {/* File Info */}
                    <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-secondary truncate overflow-hidden max-w-[150px]">
                            {value.name}
                        </p>
                        {value.size && (
                            <p className="text-xs text-gray-500">
                                {formatFileSize(value.size)}
                            </p>
                        )}
                    </div>

                    {/* Actions */}
                    <div className="flex gap-2">
                        {canExtractPdf && (
                            <SolidButton
                                onClick={() => setIsExtractionModalOpen(true)}
                                className="p-2 bg-transparent text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-md transition-colors"
                                popoverText={`Extract Data from ${label}`}
                            >
                                <FaFileImport size={16} />
                            </SolidButton>
                        )}
                        <SolidButton
                            onClick={() => setIsPreviewOpen(true)}
                            className="p-2 bg-transprent text-secondary hover:text-secondary/60 rounded-md transition-colors cursor-pointer"
                            popoverText={`View ${label}`}
                            title="Preview"
                        >
                            <FaEye size={16} />
                        </SolidButton>
                        <SolidButton
                            onClick={handleRemove}
                            className="p-2 bg-stransaprent text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors"
                            isLoading={isLoading}
                            popoverText={`Remove ${label}`}
                            checkConfirmation={true}
                            confirmationData={{
                                titleText: uiStrings.confirmDialog.deleteThisFile[locale],
                                bodyText: `${uiStrings.confirmDialog.areYouSureDelete[locale]} ${uiStrings.confirmDialog.cannotBeUndone[locale]}`,
                                confirmText: uiStrings.common.delete[locale],
                                actionColor: "!bg-red-600",
                            }}
                        >
                            <FaTrash size={16} />
                        </SolidButton>
                    </div>
                </div>
            ) : (
                // Show upload button
                <FileUploadButton
                    imageCategory={rootName}
                    parentFolderId={parentId}
                    subFolder={documentFolder}
                    tenantId={tenantId}
                    allowedTypes={allowedTypes && [...allowedTypes]}
                    onUploadComplete={handleUploadComplete}
                    maxFiles={1}
                    className="bg-primary dark:bg-background border-1 border-third-darker text-secondary"
                />
            )}

            {/* Preview Modal */}
            {value && (
                <FilePreviewModal
                    isOpen={isPreviewOpen}
                    onClose={() => setIsPreviewOpen(false)}
                    file={{
                        _id: value.fileId || "",
                        name: value.name || "",
                        path: "",
                        url: value.url,
                        size: value.size,
                        mimeType: value.mimeType,
                        createdAt: value.uploadedAt,
                    }}
                    onDownload={handleDownload}
                    onDelete={() => {}} // No delete from preview in form context
                    allowDelete={false}
                />
            )}

            {/* PDF Extraction Modal */}
            {canExtractPdf && category && (
                <PDFExtractionModal
                    isOpen={isExtractionModalOpen}
                    onClose={() => setIsExtractionModalOpen(false)}
                    itemId={parentId}
                    category={category}
                    tenantId={tenantId}
                    onSuccess={() => {
                        setIsExtractionModalOpen(false);
                        // Frontend will auto-update via websocket
                    }}
                />
            )}
        </div>
    );
}

export { DocumentFileInput };
