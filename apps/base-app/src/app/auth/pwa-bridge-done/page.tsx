/**
 * /auth/pwa-bridge-done
 *
 * Page shown in the system browser after OAuth completes. Shows a success
 * message when the bridge session was accepted, or an error message when the
 * complete endpoint redirected with an error query param.
 *
 * No hooks, no client state, no interactive elements.
 */
type PwaBridgeDonePageProps = {
    searchParams: Promise<{ error?: string }>;
};

export default async function PwaBridgeDonePage({ searchParams }: PwaBridgeDonePageProps) {
    const { error } = await searchParams;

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

    return (
        <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
            <div className="text-center max-w-sm">
                <p className="text-xl font-semibold mb-2">
                    You are signed in!
                </p>
                <p className="text-muted-foreground text-sm">
                    You can close this tab and return to the app.
                </p>
            </div>
        </div>
    );
}
