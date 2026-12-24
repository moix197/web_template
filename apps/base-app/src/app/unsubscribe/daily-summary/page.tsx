import type { Metadata } from "next";
import { headers } from "next/headers";
import { PreAuthLocaleProvider } from "@moix197/i18n";
import { resolveInitialLocale } from "@moix197/i18n/server";
import { DailySummaryUnsubscribe } from "@/components/DailySummaryUnsubscribe";
import { readUnsubscribeToken, UNSUBSCRIBE_API_PATH } from "@/lib/dailySummaryUnsubscribe";
import "@/config/languages";

// The address holds the token: not for search engines, nor for the next site visited.
export const metadata: Metadata = {
    robots: { index: false, follow: false },
    referrer: "no-referrer",
};

/**
 * Where the unsubscribe link of the daily summary email leads. Opening it
 * changes nothing (mail scanners open links): only the button does. It looks at
 * the token alone, so it can't tell anyone whether a person exists.
 */
export default async function UnsubscribeDailySummaryPage({
    searchParams,
}: Readonly<{ searchParams: Promise<{ token?: string | string[] }> }>) {
    const { token } = await searchParams;
    const isUsable = typeof token === "string" && readUnsubscribeToken(token) !== undefined;
    const initialLocale = resolveInitialLocale((await headers()).get("accept-language"));
    return (
        <PreAuthLocaleProvider initialLocale={initialLocale}>
            <DailySummaryUnsubscribe endpoint={isUsable ? `${UNSUBSCRIBE_API_PATH}?token=${token}` : null} />
        </PreAuthLocaleProvider>
    );
}
