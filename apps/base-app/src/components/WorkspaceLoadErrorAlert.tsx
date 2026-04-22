"use client";
import { Alert, AlertTitle, AlertDescription } from "@moix197/base-ui";

export function WorkspaceLoadErrorAlert({
    error,
    className,
}: {
    error: string;
    className?: string;
}) {
    return (
        <Alert variant="destructive" className={className}>
            <AlertTitle>Failed to load workspace data</AlertTitle>
            <AlertDescription>
                <p>{error}</p>
                <p className="mt-2">Please refresh the page to try again.</p>
            </AlertDescription>
        </Alert>
    );
}
