"use client";
import { Alert, AlertTitle, AlertDescription } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";

export function WorkspaceLoadErrorAlert({
    error,
    className,
}: {
    error: string;
    className?: string;
}) {
    const { locale } = useLocale();
    return (
        <Alert variant="destructive" className={className}>
            <AlertTitle>{uiStrings.workspace.failedToLoadWorkspace[locale]}</AlertTitle>
            <AlertDescription>
                <p>{error}</p>
                <p className="mt-2">{uiStrings.workspace.pleaseRefresh[locale]}</p>
            </AlertDescription>
        </Alert>
    );
}
