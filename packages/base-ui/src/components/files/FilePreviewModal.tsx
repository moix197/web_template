"use client";

import { GenericModal } from "../modals/GenericModal";
import { SolidButton } from "../buttons/GeneralButtons";
import { FaDownload } from "@react-icons/all-files/fa/FaDownload";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { useState } from "react";
import { uiStrings, useLocale } from "@moix197/i18n";

interface FilePreviewModalProps {
    isOpen: boolean;
    onClose: () => void;
    file: {
        _id: string;
        name: string;
        path: string;
        url?: string; // Signed URL from database
        size?: number;
        mimeType?: string;
        uploadedBy?: string;
        uploadedByDisplay?: {
            name?: string;
            email?: string;
        };
        createdAt?: string;
    } | null;
    onDownload: (file: any) => void;
    onDelete: (fileId: string, fileName: string) => void;
    allowDelete?: boolean;
}

function FilePreviewModal({
    isOpen,
    onClose,
    file,
    onDownload,
    onDelete,
    allowDelete = true,
}: FilePreviewModalProps) {
    const [isLoading, setIsLoading] = useState(true);
    const [hasError, setHasError] = useState(false);
    const { locale } = useLocale();

    if (!file) return null;

    // Use stored URL from database (signed URL for private buckets or public URL)
    // Fallback to constructing public URL if url field is missing
    const fileUrl =
        file.url || `${process.env.NEXT_PUBLIC_IMAGE_BASE_URL}/${file.path}`;

    // Format file size
    const formatFileSize = (bytes?: number) => {
        if (!bytes) return uiStrings.common.unknownSize[locale];
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    // Format date
    const formatDate = (dateString?: string) => {
        if (!dateString) return "Unknown date";
        const date = new Date(dateString);
        return date.toLocaleDateString("en-US", {
            year: "numeric",
            month: "long",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
    };

    // Determine if file is previewable
    const isImage = file.mimeType?.startsWith("image/");
    const isPdf = file.mimeType === "application/pdf";
    const isVideo =
        file.mimeType?.startsWith("video/") ||
        file.path?.match(/\.(mp4|webm|ogg)$/i);
    const isText =
        file.mimeType?.startsWith("text/") ||
        file.path?.match(/\.(txt|md|json|js|ts|tsx|jsx|css|html)$/i);

    const isPreviewable = isImage || isPdf || isVideo || isText;

    // Render file preview
    const renderPreview = () => {
        if (!isPreviewable) {
            return (
                <div className="flex flex-col items-center justify-center py-16 ">
                    <p className="mb-4 text-secondary opacity-80">
                        Preview not available for this file type
                    </p>
                    <SolidButton
                        onClick={() => onDownload(file)}
                        className="!bg-blue-600 hover:!bg-blue-700"
                    >
                        <FaDownload className="mr-2" />
                        {uiStrings.common.download[locale]}
                    </SolidButton>
                </div>
            );
        }

        if (isImage) {
            return (
                <div className="flex items-center justify-center bg-fourth  rounded-lg p-4">
                    {isLoading && (
                        <div className="text-gray-500">{uiStrings.files.loadingImage[locale]}</div>
                    )}
                    <img
                        src={fileUrl}
                        alt={file.name}
                        className="max-w-full max-h-[60vh] object-contain"
                        onLoad={() => setIsLoading(false)}
                        onError={() => {
                            setIsLoading(false);
                            setHasError(true);
                        }}
                        style={{ display: isLoading ? "none" : "block" }}
                    />
                    {hasError && (
                        <div className="text-red-500">{uiStrings.files.failedToLoadImage[locale]}</div>
                    )}
                </div>
            );
        }

        if (isPdf) {
            return (
                <div className="w-full bg-gray-100 dark:bg-gray-800 rounded-lg overflow-hidden">
                    <iframe
                        src={`${fileUrl}#toolbar=0`}
                        className="w-full h-[70vh]"
                        title={file.name}
                        onLoad={() => setIsLoading(false)}
                    />
                    {isLoading && (
                        <div className="text-center py-8 text-gray-500">
                            {uiStrings.files.loadingPdf[locale]}
                        </div>
                    )}
                </div>
            );
        }

        if (isVideo) {
            return (
                <div className="bg-gray-100 dark:bg-gray-800 rounded-lg p-4">
                    <video
                        src={fileUrl}
                        controls
                        className="w-full max-h-[60vh]"
                        onLoadedData={() => setIsLoading(false)}
                        onError={() => {
                            setIsLoading(false);
                            setHasError(true);
                        }}
                    >
                        Your browser does not support the video tag.
                    </video>
                    {hasError && (
                        <div className="text-red-500 text-center mt-4">
                            Failed to load video
                        </div>
                    )}
                </div>
            );
        }

        if (isText) {
            return (
                <div className="bg-gray-100 dark:bg-gray-800 rounded-lg p-4 overflow-auto max-h-[60vh]">
                    <iframe
                        src={fileUrl}
                        className="w-full h-[60vh] bg-white dark:bg-gray-900"
                        title={file.name}
                        onLoad={() => setIsLoading(false)}
                    />
                    {isLoading && (
                        <div className="text-center py-8 text-gray-500">
                            Loading file...
                        </div>
                    )}
                </div>
            );
        }

        return null;
    };

    return (
        <GenericModal
            dismissible={true}
            isOpen={isOpen}
            onClose={onClose}
            size="6xl"
            title={file.name}
            className="!max-w-6xl !w-full"
        >
            <div className="space-y-0">
                {/* File Metadata */}
                <div className="border-b border-gray-200 dark:border-gray-600 pb-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-gray-600 dark:text-gray-400">
                        <div>
                            <span className="font-medium">{uiStrings.files.size[locale]}:</span>{" "}
                            {formatFileSize(file.size)}
                        </div>
                        <div>
                            <span className="font-medium">{uiStrings.files.uploaded[locale]}:</span>{" "}
                            {formatDate(file.createdAt)}
                        </div>
                        {file.uploadedByDisplay?.name && (
                            <div className="md:col-span-2">
                                <span className="font-medium">
                                    {uiStrings.files.uploadedBy[locale]}:
                                </span>{" "}
                                {file.uploadedByDisplay.name}
                                {file.uploadedByDisplay.email &&
                                    ` (${file.uploadedByDisplay.email})`}
                            </div>
                        )}
                    </div>
                </div>

                {/* File Preview */}
                <div className="min-h-[200px]">{renderPreview()}</div>

                {/* Actions */}
                <div className="flex gap-3 justify-end border-t border-gray-200 dark:border-gray-600 pt-4">
                    <SolidButton
                        onClick={() => onDownload(file)}
                        className="!bg-blue-600 hover:!bg-blue-700"
                    >
                        <FaDownload className="mr-2" />
                        {uiStrings.common.download[locale]}
                    </SolidButton>

                    {allowDelete && (
                        <SolidButton
                            onClick={() => onDelete(file._id, file.name)}
                            className="!bg-red-600 hover:!bg-red-700"
                            checkConfirmation={true}
                            confirmationData={{
                                titleText: uiStrings.confirmDialog.deleteThisPreset[locale],
                                bodyText: uiStrings.confirmDialog.areYouSureDelete[locale],
                                confirmText: uiStrings.common.delete[locale],
                                actionColor: "!bg-red-600",
                            }}
                        >
                            <FaTrash className="mr-2" />
                            {uiStrings.common.delete[locale]}
                        </SolidButton>
                    )}
                </div>
            </div>
        </GenericModal>
    );
}

export default FilePreviewModal;
