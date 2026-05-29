"use client";

import { useState } from "react";
import {
    SectionBorder,
    SolidButton,
    postCall,
    useFileDownload,
} from "@moix197/base-ui";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { FaDownload } from "@react-icons/all-files/fa/FaDownload";
import { FaFile } from "@react-icons/all-files/fa/FaFile";
import { FaImage } from "@react-icons/all-files/fa/FaImage";
import { FaFilePdf } from "@react-icons/all-files/fa/FaFilePdf";
import { FaFileWord } from "@react-icons/all-files/fa/FaFileWord";
import { FaFileExcel } from "@react-icons/all-files/fa/FaFileExcel";
import { useNotificationActions } from "@moix197/notifications";
import { FileUploadButton } from "./FileUploadButton";
import FilePreviewModal from "./FilePreviewModal";

interface FileListDisplayProps {
    rootName: string; // e.g., "projects" (parent category)
    itemId: string; // e.g., project._id (parent item ID)
    label?: string;
    allowUpload?: boolean;
    allowDelete?: boolean;
    category?: string;
    parentCategory?: string;
    activeTenantId: string;
    existingValues: any[];
}

interface FileItem {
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
}

function FileListDisplay({
    rootName,
    itemId,
    label = "Files",
    allowUpload = true,
    allowDelete = true,
    category = "",
    parentCategory = "",
    activeTenantId,
    existingValues = [],
}: FileListDisplayProps) {
    const { showNotification } = useNotificationActions();
    const { downloadFile } = useFileDownload();
    const [selectedFile, setSelectedFile] = useState<FileItem | null>(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const { locale } = useLocale();

    // Open file preview
    const handleFileClick = (file: FileItem) => {
        setSelectedFile(file);
        setIsPreviewOpen(true);
    };

    // Close preview modal
    const handleClosePreview = () => {
        setIsPreviewOpen(false);
        setSelectedFile(null);
    };

    // Delete file - parent component will auto-refresh the list
    const handleDelete = async (fileId: string, fileName: string) => {
        setIsLoading(true);
        try {
            const response = await postCall("/api/fileSystem/delete", {
                fileId,
                activeTenantId,
            });
            showNotification(response);
            // Parent component handles refresh automatically
        } catch (error) {
            showNotification({
                err: true,
                message: "Failed to delete file",
            });
        }
        setIsLoading(false);
    };

    // Download file
    const handleDownload = (file: FileItem) => {
        // Use stored URL from database (signed URL for private buckets or public URL)
        // Fallback to constructing public URL if url field is missing
        const fileUrl =
            file.url ||
            `${process.env.NEXT_PUBLIC_IMAGE_BASE_URL}/${file.path}`;

        downloadFile({
            url: fileUrl,
            filename: file.name,
        });
    };

    // Get file icon based on mime type
    const getFileIcon = (mimeType?: string) => {
        if (!mimeType) return <FaFile className="text-secondary" size={24} />;

        if (mimeType.startsWith("image/"))
            return <FaImage className="text-blue-500" size={24} />;
        if (mimeType === "application/pdf")
            return <FaFilePdf className="text-red-500" size={24} />;
        if (mimeType.includes("word") || mimeType.includes("document"))
            return <FaFileWord className="text-blue-600" size={24} />;
        if (mimeType.includes("excel") || mimeType.includes("spreadsheet"))
            return <FaFileExcel className="text-green-600" size={24} />;

        return <FaFile className="text-gray-500" size={24} />;
    };

    // Format file size
    const formatFileSize = (bytes?: number) => {
        if (!bytes) return uiStrings.common.unknownSize[locale];
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    return (
        <SectionBorder
            className="w-full"
            collapsible={true}
            pageKey={`${parentCategory}_${category}`}
            title={label}
            headerContent={
                <FileUploadButton
                    imageCategory={rootName}
                    parentFolderId={itemId}
                    tenantId={activeTenantId}
                />
            }
        >
            <div>
                {/* Grid of file squares */}
                {existingValues.length === 0 ? (
                    <div className="text-center text-secondary">
                        {uiStrings.files.noFilesUploaded[locale]}
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                        {existingValues.map((file) => (
                            <div
                                key={file._id}
                                onClick={() => handleFileClick(file)}
                                className="relative group bg-primary rounded-lg border border-gray-200 dark:border-gray-700 p-3 hover:border-primary transition-colors cursor-pointer"
                            >
                                {/* File Icon - Centered */}
                                <div className="flex justify-center mb-2">
                                    {getFileIcon(file.mimeType)}
                                </div>

                                {/* File Name - Truncated */}
                                <h4
                                    className="text-xs font-medium text-secondary truncate text-center mb-1"
                                    title={file.name}
                                >
                                    {file.name}
                                </h4>

                                {/* File Size - Smaller */}
                                <p className="text-[10px] text-gray-500 text-center">
                                    {formatFileSize(file.size)}
                                </p>

                                {/* Actions - Show on hover */}
                                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleDownload(file);
                                        }}
                                        className="p-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs"
                                        title={uiStrings.common.download[locale]}
                                    >
                                        <FaDownload size={12} />
                                    </button>

                                    {allowDelete && (
                                        <SolidButton
                                            onClick={(e) => {
                                                e?.stopPropagation();
                                                handleDelete(
                                                    file._id,
                                                    file.name,
                                                );
                                            }}
                                            isLoading={isLoading}
                                            size="sm"
                                            className="!p-1.5 !bg-red-600 hover:!bg-red-700 !text-xs"
                                            checkConfirmation={true}
                                            confirmationData={{
                                                titleText: uiStrings.confirmDialog.deleteThisFile[locale],
                                                bodyText: interpolate(uiStrings.files.deleteFileConfirm[locale], { name: file.name }),
                                                confirmText: uiStrings.common.delete[locale],
                                                actionColor: "!bg-red-600",
                                            }}
                                        >
                                            <FaTrash size={12} />
                                        </SolidButton>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* File Preview Modal */}
            <FilePreviewModal
                isOpen={isPreviewOpen}
                onClose={handleClosePreview}
                file={selectedFile}
                onDownload={handleDownload}
                onDelete={handleDelete}
                allowDelete={allowDelete}
            />
        </SectionBorder>
    );
}

export default FileListDisplay;
