import { useEffect, useState } from "react";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import { isRecord, readProperty } from "@moix197/helpers";
import { getCall, postCall } from "@moix197/base-ui";
import { usePathname } from "@moix197/next-ui";
import React from "react";

interface FileEntry {
    _id?: string;
    name?: string;
    isDirectory?: boolean;
    path?: string;
}

interface FileExplorerProps {
    initialPath?: string;
    isFormSelection?: boolean;
    setValue: (value: string) => void;
    setIsModalOpen: (isModalOpen?: boolean) => void;
    imageCategory?: string;
    useItemIdAsImageParent?: boolean;
    parentCategory?: string;
    parentItemId?: string;
    activeTenantId?: string;
}

function FileExplorer({
    initialPath,
    isFormSelection = false,
    setValue,
    setIsModalOpen,
    imageCategory,
    useItemIdAsImageParent,
    parentCategory,
    parentItemId,
    activeTenantId,
}: FileExplorerProps) {
    const [isLoading, setIsLoading] = useState(false);
    const [layout, setLayout] = useState("grid");
    const { showNotification } = useNotificationActions();
    const [files, setFiles] = useState<FileEntry[]>([]);
    const path = usePathname();
    //useDashboardData("fileSystem", setFiles, null, null);

    useEffect(() => {
        loadContentData();
    }, []);

    async function loadContentData() {
        setIsLoading(true);
        const newValObj = {
            rootName: useItemIdAsImageParent
                ? getParentFolderIdFromURL()
                : imageCategory,
        };

        const data = await getCall("/api/getData", {
            category: "fileSystem",
            activeTenantId,
            data: JSON.stringify(newValObj),
        });

        const value = readProperty(readProperty(data, "result"), "value");
        const entries: unknown[] | undefined = Array.isArray(value) ? value : undefined;

        entries?.push({
            name: imageCategory,
            isDirectory: true,
            path: imageCategory,
        });

        if (useItemIdAsImageParent) {
            entries?.push({
                name: getParentFolderIdFromURL(),
                isDirectory: true,
                path: `${imageCategory}/${getParentFolderIdFromURL()}`,
            });
        }

        setFiles((entries ?? []).filter(isRecord));
        setIsLoading(false);
    }

    const fileUploadConfigUrl = {
        url: "/api/upload",
    };

    function getParentFolderIdFromURL() {
        if (!useItemIdAsImageParent) return null;
        const parentFolderId = path.split("/");
        return parentFolderId[parentFolderId?.length - 1];
    }

    const handleFileUploading = (file: File, parentFolder?: FileEntry | null) => {
        // Use parentItemId from props if available, otherwise fallback to URL
        const parentFolderId = parentItemId || getParentFolderIdFromURL();
        return {
            imageCategory,
            parentFolderId,
            parentId: parentFolder?._id,
            parentCategory: parentCategory || imageCategory,
            parentItemId: parentItemId,
            tenantId: activeTenantId,
        };
    };

    const handleCreateFolder = async (name: string, parentFolder?: FileEntry | null) => {
        setIsLoading(true);
        // Use parentItemId from props if available, otherwise fallback to URL
        const parentFolderId = parentItemId || getParentFolderIdFromURL();

        const result = await postCall("/api/fileSystem/createFolder", {
            name: name,
            parentId: parentFolder?._id,
            parentCategory: imageCategory,
            parentFolderId: parentFolderId,
            parentItemId: parentItemId,
            tenantId: activeTenantId,
        });

        showNotification(notificationFromResponse(result));
        setIsLoading(false);
        loadContentData();
    };

    function handleLayoutChange() {
        setLayout(layout == "grid" ? "list" : "grid");
    }

    async function handleFileUploaded(response: string) {
        const result: unknown = JSON.parse(response);
        showNotification(notificationFromResponse(result));
        loadContentData();
    }

    async function handleRename(item: FileEntry | undefined, newName: string) {
        const result = await postCall("/api/fileSystem/renameItem", {
            newName,
            id: item?._id,
            tenantId: activeTenantId,
        });
        showNotification(notificationFromResponse(result));
    }

    function confirmSelectionAndReturnValue(selectedValue: FileEntry[]) {
        const selected = selectedValue[0];
        if (!selected) {
            throw new TypeError("Cannot read properties of undefined (reading 'isDirectory')");
        }
        if (selected.isDirectory) return;
        if (confirm("Do you want to use this image?")) {
            setValue(
                `${process.env.NEXT_PUBLIC_IMAGE_BASE_URL}/${selected.path}`
            );
            setIsModalOpen(false);
        }
    }
    return (
        <>
            <div>
                {/*<FileManager
                    fileUploadConfig={fileUploadConfigUrl}
                    onRefresh={loadContentData}
                    files={files}
                    isLoading={isLoading}
                    initialPath={`/${imageCategory}/`}
                    enableFilePreview
                    filePreviewPath={`${process.env.NEXT_PUBLIC_IMAGE_BASE_URL}${imageCategory}`}
                    onCreateFolder={handleCreateFolder}
                    onFileUploading={handleFileUploading}
                    onFileUploaded={handleFileUploaded}
                    onLayoutChange={handleLayoutChange}
                    onRename={handleRename}
                    onSelect={confirmSelectionAndReturnValue}
                />*/}
            </div>
        </>
    );
}

export { FileExplorer };
