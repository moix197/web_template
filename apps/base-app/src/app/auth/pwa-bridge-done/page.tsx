/**
 * /auth/pwa-bridge-done
 *
 * Static page shown in the system browser after OAuth completes and the
 * bridge session is marked as accepted. Its only purpose is to give the
 * system browser a landing page — the PWA's polling loop detects completion
 * independently.
 *
 * No hooks, no client state, no interactive elements.
 */
export default function PwaBridgeDonePage() {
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
