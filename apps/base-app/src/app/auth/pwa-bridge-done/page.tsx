/**
 * /auth/pwa-bridge-done
 *
 * Page shown in the system browser after OAuth completes. Shows a contextual
 * success message based on the `result` query param, or an error message when
 * the complete endpoint redirected with an `error` query param.
 *
 * Supported `result` values:
 *   - "emailConnect=success" — shown after Gmail connect (not a login)
 *   - (absent)               — default success, shown after Google sign-in
 *
 * No hooks, no client state, no interactive elements.
 */
type PwaBridgeDonePageProps = {
    searchParams: Promise<{ error?: string; result?: string }>;
};

function resolveSuccessMessage(result: string | undefined): {
    heading: string;
    subtext: string;
} {
    if (result === "emailConnect=success") {
        return {
            heading: "Gmail connected!",
            subtext: "You can close this tab and return to the app.",
        };
    }

    return {
        heading: "You are signed in!",
        subtext: "You can close this tab and return to the app.",
    };
}

export default async function PwaBridgeDonePage({ searchParams }: PwaBridgeDonePageProps) {
    const { error, result } = await searchParams;

    if (error) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
                <div className="text-center max-w-sm">
                    <p className="text-xl font-semibold mb-2 text-red-600">
                        Something went wrong
                    </p>
                    <p className="text-muted-foreground text-sm">
                        Something went wrong. Please return to the app and try again.
                    </p>
                </div>
            </div>
        );
    }

    const { heading, subtext } = resolveSuccessMessage(result);

    return (
        <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
            <div className="text-center max-w-sm">
                <p className="text-xl font-semibold mb-2">
                    {heading}
                </p>
                <p className="text-muted-foreground text-sm">
                    {subtext}
                </p>
            </div>
        </div>
    );
}
