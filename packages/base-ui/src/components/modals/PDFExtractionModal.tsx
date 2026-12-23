"use client";

import { useState, useEffect } from "react";
import { SolidButton } from "../buttons/GeneralButtons";
import { LoadingCont } from "../loaders/LoadingCont";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import { postCall } from "../../utils/helpers";
import { GenericModal } from "./GenericModal";
import { uiStrings, useLocale } from "@moix197/i18n";

interface PDFExtractionModalProps {
    isOpen: boolean;
    onClose: () => void;
    itemId: string;
    category: string;
    tenantId: string | undefined;
    onSuccess: () => void;
}

export default function PDFExtractionModal({
    isOpen,
    onClose,
    itemId,
    category,
    tenantId,
    onSuccess,
}: PDFExtractionModalProps) {
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    // Extract and update when modal opens
    useEffect(() => {
        if (isOpen && !isLoading && !success && !error) {
            handleExtractAndUpdate();
        }
    }, [isOpen]);

    const handleExtractAndUpdate = async () => {
        setIsLoading(true);
        setError(null);

        try {
            const result = await postCall("/api/pdf/extract-and-update", {
                itemId,
                category,
                activeTenant: { _id: tenantId },
            });

            const notice = notificationFromResponse(result);

            if (!notice.err) {
                setSuccess(true);
                showNotification({
                    err: false,
                    message: notice.message || "PDF data extracted and applied successfully",
                });

                // Close after brief delay to show success message
                setTimeout(() => {
                    onSuccess();
                }, 1500);
            } else {
                setError(notice.message || "Failed to extract PDF data");
                showNotification(notice);
            }
        } catch (error) {
            const errorMsg = "An unexpected error occurred during PDF extraction";
            setError(errorMsg);
            showNotification({
                err: true,
                message: errorMsg,
            });
        } finally {
            setIsLoading(false);
        }
    };

    const handleClose = () => {
        // Reset state
        setIsLoading(false);
        setError(null);
        setSuccess(false);
        onClose();
    };

    return (
        <GenericModal
            isOpen={isOpen}
            onClose={handleClose}
            title={uiStrings.files.extractDataFromPdf[locale]}
            size="lg"
            dismissible={!isLoading}
        >
            <div className="space-y-4 py-4">
                {isLoading ? (
                    <div className="text-center py-8">
                        <LoadingCont isLoading={true} size="md" />
                        <p className="mt-4 text-gray-600 dark:text-gray-400">
                            Extracting data from PDF and updating records...
                        </p>
                    </div>
                ) : success ? (
                    <div className="text-center py-8">
                        <div className="mb-4 text-green-600 dark:text-green-400">
                            <svg
                                className="w-16 h-16 mx-auto"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M5 13l4 4L19 7"
                                />
                            </svg>
                        </div>
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                            Success!
                        </h3>
                        <p className="text-gray-600 dark:text-gray-400">
                            PDF data has been extracted and applied to your records.
                        </p>
                        <p className="text-sm text-gray-500 dark:text-gray-500 mt-2">
                            Refreshing...
                        </p>
                    </div>
                ) : error ? (
                    <div className="text-center py-8">
                        <div className="mb-4 text-red-600 dark:text-red-400">
                            <svg
                                className="w-16 h-16 mx-auto"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M6 18L18 6M6 6l12 12"
                                />
                            </svg>
                        </div>
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                            Extraction Failed
                        </h3>
                        <p className="text-gray-600 dark:text-gray-400 mb-4">
                            {error}
                        </p>
                        <div className="flex justify-center space-x-3">
                            <SolidButton
                                onClick={handleExtractAndUpdate}
                                className="!bg-blue-600 hover:!bg-blue-700"
                            >
                                Try Again
                            </SolidButton>
                            <SolidButton
                                onClick={handleClose}
                                className="!bg-gray-500 hover:!bg-gray-600"
                            >
                                Close
                            </SolidButton>
                        </div>
                    </div>
                ) : null}
            </div>
        </GenericModal>
    );
}
