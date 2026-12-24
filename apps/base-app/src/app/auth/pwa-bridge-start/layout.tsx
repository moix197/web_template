import { headers } from "next/headers";
import { resolveInitialLocale } from "@moix197/i18n/server";
import { PreAuthLocaleProvider } from "@moix197/i18n";
import "@/config/languages";

/**
 * Pre-auth layout for `/auth/pwa-bridge-start`. Mirrors the login and verify
 * layout patterns exactly: resolves the visitor's locale server-side from the
 * `Accept-Language` header and seeds `PreAuthLocaleProvider` so the bridge page
 * renders in the browser language on first paint. Calling `headers()` here makes
 * only this segment dynamic; the ISR-cached root layout is unaffected.
 */
export default async function PwaBridgeStartLayout({ children }: { children: React.ReactNode }) {
    const headersList = await headers();
    const initialLocale = resolveInitialLocale(headersList.get("accept-language"));

    return (
        <PreAuthLocaleProvider initialLocale={initialLocale}>
            {children}
        </PreAuthLocaleProvider>
    );
}
