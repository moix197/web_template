"use client";

import { useRef, useState } from "react";
import { SolidButton } from "../buttons/GeneralButtons";
import { FaUpload } from "@react-icons/all-files/fa/FaUpload";
import { useNotificationActions } from "@moix197/notifications";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";
import { isRecord, readProperty, readPropertyStrict } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";

interface FileUploadButtonProps {
    imageCategory: string; // e.g., "projects", "tasks" (parent category)
    parentFolderId: string | undefined; // Parent item ID
    tenantId: string | undefined; // Active tenant ID
    subFolder?: string; // Optional subfolder within parent (e.g., "contract", "timeline")
    onUploadComplete?: (files?: DataRecord[]) => void; // Optional callback with uploaded file data
    className?: string; // Optional button styling
    disabled?: boolean; // Optional disable state
    maxFiles?: number; // Optional max number of files (default: unlimited)
    allowedTypes?: string[]; // Optional allowed MIME types (e.g., ["application/pdf"])
}

export function FileUploadButton({
    imageCategory,
    parentFolderId,
    tenantId,
    subFolder,
    onUploadComplete,
    className = "",
    disabled = false,
    maxFiles,
    allowedTypes,
}: FileUploadButtonProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isUploading, setIsUploading] = useState(false);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (files && files.length > 0) {
            let selectedFiles = Array.from(files);

            // Limit files if maxFiles is set
            if (maxFiles && selectedFiles.length > maxFiles) {
                selectedFiles = selectedFiles.slice(0, maxFiles);
                showNotification({
                    err: false,
                    message: interpolate(uiStrings.files.uploadOnlyNFiles[locale], {
                        count: maxFiles,
                    }),
                });
            }

            // Validate file types if allowedTypes is set
            if (allowedTypes && allowedTypes.length > 0) {
                const invalidFiles = selectedFiles.filter(
                    (file) => !allowedTypes.includes(file.type)
                );

                if (invalidFiles.length > 0) {
                    showNotification({
                        err: true,
                        message: interpolate(uiStrings.files.uploadInvalidTypes[locale], {
                            types: invalidFiles.map((f) => f.name).join(", "),
                        }),
                    });
                    e.target.value = "";
                    return;
                }
            }

            handleUpload(selectedFiles);
        }
        // Reset input so same file can be uploaded again if deleted
        e.target.value = "";
    };

    const handleUpload = async (files: File[]) => {
        setIsUploading(true);

        let successCount = 0;
        let errorCount = 0;
        const uploadedFiles: DataRecord[] = [];

        for (const file of files) {
            try {
                const formData = new FormData();
                formData.append("file", file);
                formData.append("imageCategory", imageCategory);
                formData.append("parentFolderId", String(parentFolderId));
                formData.append("tenantId", String(tenantId));

                // Add subFolder if provided
                if (subFolder) {
                    formData.append("subFolder", subFolder);
                }

                const response = await fetch("/api/upload", {
                    method: "POST",
                    body: formData,
                });

                const result: unknown = await response.json();

                // Strict read: a null body throws here, as before.
                if (readPropertyStrict(result, "err")) {
                    errorCount++;
                    showNotification({
                        err: true,
                        message: interpolate(uiStrings.files.uploadFailedNamed[locale], {
                            name: file.name,
                            reason: readProperty(result, "message"),
                        }),
                    });
                } else {
                    successCount++;
                    // Collect uploaded file data for callback
                    const uploaded = readProperty(result, "value");
                    if (isRecord(uploaded)) {
                        uploadedFiles.push(uploaded);
                    }
                }
            } catch (error) {
                errorCount++;
                showNotification({
                    err: true,
                    message: interpolate(uiStrings.files.uploadFailedNamed[locale], {
                        name: file.name,
                        reason: uiStrings.files.uploadNetworkError[locale],
                    }),
                });
            }
        }

        setIsUploading(false);

        // Show summary notification
        if (successCount > 0) {
            showNotification({
                err: false,
                message:
                    successCount === 1
                        ? uiStrings.files.uploadSuccessSingle[locale]
                        : interpolate(uiStrings.files.uploadSuccessMultiple[locale], {
                              count: successCount,
                          }),
            });

            // Trigger callback with uploaded file data if provided
            if (onUploadComplete) {
                onUploadComplete(uploadedFiles);
            }
        }

        if (errorCount > 0 && successCount === 0) {
            showNotification({
                err: true,
                message:
                    errorCount === 1
                        ? uiStrings.files.uploadFailedSingle[locale]
                        : interpolate(uiStrings.files.uploadFailedMultiple[locale], {
                              count: errorCount,
                          }),
            });
        }
    };

    const handleButtonClick = () => {
        if (!disabled && !isUploading) {
            fileInputRef.current?.click();
        }
    };

    return (
        <>
            {/* Hidden file input */}
            <input
                ref={fileInputRef}
                type="file"
                multiple={!maxFiles || maxFiles > 1}
                accept={allowedTypes?.join(",")}
                className="hidden"
                onChange={handleFileSelect}
                disabled={disabled || isUploading}
            />

            {/* Upload button */}
            <SolidButton
                onClick={handleButtonClick}
                isLoading={isUploading}
                disabled={disabled}
                className={className}
                popoverText={maxFiles === 1 ? "Upload File" : "Upload Files"}
            >
                <FaUpload />
            </SolidButton>
        </>
    );
}
