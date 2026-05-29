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
import { headers } from "next/headers";
import { parseAcceptLanguage } from "@moix197/i18n/server";
import { uiStrings } from "@moix197/i18n";

type PwaBridgeDonePageProps = {
    searchParams: Promise<{ error?: string; result?: string }>;
};

function resolveSuccessMessage(
    result: string | undefined,
    locale: string
): {
    heading: string;
    subtext: string;
} {
    if (result === "emailConnect=success") {
        return {
            heading: uiStrings.auth.pwaBridgeDoneGmailHeading[locale as "en" | "es"],
            subtext: uiStrings.auth.pwaBridgeDoneSubtext[locale as "en" | "es"],
        };
    }

    return {
        heading: uiStrings.auth.pwaBridgeDoneHeading[locale as "en" | "es"],
        subtext: uiStrings.auth.pwaBridgeDoneSubtext[locale as "en" | "es"],
    };
}

export default async function PwaBridgeDonePage({ searchParams }: PwaBridgeDonePageProps) {
    const { error, result } = await searchParams;
    const headersList = await headers();
    const locale = parseAcceptLanguage(headersList.get("accept-language") ?? "");

    if (error) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
                <div className="text-center max-w-sm">
                    <p className="text-xl font-semibold mb-2 text-red-600">
                        {uiStrings.auth.pwaBridgeDoneErrorHeading[locale as "en" | "es"]}
                    </p>
                    <p className="text-muted-foreground text-sm">
                        {uiStrings.auth.pwaBridgeDoneErrorSubtext[locale as "en" | "es"]}
                    </p>
                </div>
            </div>
        );
    }

    const { heading, subtext } = resolveSuccessMessage(result, locale);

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
