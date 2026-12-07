import { FaFolder } from "@react-icons/all-files/fa/FaFolder";
import { defineCategoryConfig } from "@moix197/helpers";

const fileSystem = defineCategoryConfig({
    data: {
        name: "fileSystem",
        singularName: { en: "File", es: "Archivo" },
        pluralName: { en: "Files", es: "Archivos" },
        icon: FaFolder,
        hideFromNav: true,
    },
    forms: {
        read: {
            values: [
                { name: "tenantId" },
                { name: "name" },
                { name: "isDirectory" },
                { name: "path" },
                { name: "rootName" },
                { name: "size" },
                { name: "mimeType" },
                { name: "url" },
                { name: "uploadedByDisplay" },
                { name: "documentRef" },
                { name: "createdAt" },
            ],
        },
    },
    // No forms needed - FileExplorer component handles all file operations
    // This config exists purely for:
    // 1. Enabling useDashboardData hook (caching, websocket updates)
    // 2. Infrastructure integration with DashboardContext
    // 3. Future extensibility if needed
    //
    // File access is controlled by parent item permissions
    // (e.g., access to project = access to project's files)
});

export default fileSystem;
