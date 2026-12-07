/** A stored file record as FileListDisplay / FilePreviewModal show it. */
export interface FileItem {
    _id?: string;
    name?: string;
    path?: string;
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
