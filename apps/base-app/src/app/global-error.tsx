"use client";
import { useEffect } from "react";

// Replaces the root layout when it crashes, so it must render <html>/<body>
// and cannot rely on providers, Tailwind theme classes or shared components.
export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error("[global-error]", error.digest ?? "", error);
    }, [error]);

    return (
        <html lang="en">
            <body
                style={{
                    margin: 0,
                    minHeight: "100vh",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: "system-ui, sans-serif",
                    textAlign: "center",
                }}
            >
                <div role="alert">
                    <h1>Something went wrong</h1>
                    <p>An unexpected error occurred. Please try again.</p>
                    {error.digest && <small>Ref: {error.digest}</small>}
                    <div style={{ marginTop: 16 }}>
                        <button type="button" onClick={reset}>
                            Try again
                        </button>
                    </div>
                </div>
            </body>
        </html>
    );
}
