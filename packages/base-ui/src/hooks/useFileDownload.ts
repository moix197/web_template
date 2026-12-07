import { useCallback } from "react";

interface DownloadOptions {
    url: string;
    /** Unset names download as "undefined" (the DOM property stringifies it). */
    filename: string | undefined;
}

/**
 * Hook for downloading files with proper download behavior
 *
 * @example
 * const { downloadFile } = useFileDownload();
 *
 * downloadFile({
 *   url: "https://example.com/file.pdf",
 *   filename: "document.pdf"
 * });
 */
export function useFileDownload() {
    const downloadFile = useCallback(({ url, filename }: DownloadOptions) => {
        // Create temporary anchor element to force download
        const link = document.createElement("a");
        link.href = url;
        link.download = String(filename); // Force download with specified filename
        link.target = "_blank"; // Fallback: open in new tab if download fails
        link.rel = "noopener noreferrer"; // Security best practice

        // Append to body (required for Firefox)
        document.body.appendChild(link);

        // Trigger download
        link.click();

        // Cleanup
        document.body.removeChild(link);
    }, []);

    return { downloadFile };
}
