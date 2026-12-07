"use client";
import { useEffect } from "react";
import { SolidButton } from "@moix197/base-ui";

// Shown by error boundaries. Never renders error.message/stack: in production
// Next strips them anyway, and in dev they are in the console.
export function RouteErrorFallback({
    error,
    reset,
    fullScreen = true,
}: {
    error: Error & { digest?: string };
    reset: () => void;
    fullScreen?: boolean;
}) {
    useEffect(() => {
        console.error("[route-error]", error.digest ?? "", error);
    }, [error]);

    return (
        <div
            role="alert"
            className={`flex items-center justify-center p-6 bg-primary text-secondary ${
                fullScreen ? "min-h-screen" : "min-h-[50vh]"
            }`}
        >
            <div className="max-w-md text-center space-y-3">
                <h1 className="text-2xl font-bold">Something went wrong</h1>
                <p className="text-gray-600">
                    An unexpected error occurred. Please try again.
                </p>
                {error.digest && (
                    <p className="text-xs text-gray-500">Ref: {error.digest}</p>
                )}
                <SolidButton onClick={reset} className="mt-2">
                    Try again
                </SolidButton>
            </div>
        </div>
    );
}
