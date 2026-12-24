"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, postCall, SolidButton } from "@moix197/base-ui";
import { readProperty } from "@moix197/helpers";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import { brand } from "@moix197/product";
import "@/config/languages";

const texts = uiStrings.dailySummary;

type Step = "confirm" | "done" | "invalid";
const STEP_TEXTS = {
    confirm: { title: texts.stopTitle, body: texts.stopBody },
    done: { title: texts.stoppedTitle, body: texts.stoppedBody },
    invalid: { title: texts.badLinkTitle, body: texts.badLinkBody },
} as const;

/** `endpoint`: what the button posts to; null when the link can't be used. */
export function DailySummaryUnsubscribe({ endpoint }: Readonly<{ endpoint: string | null }>) {
    const { locale } = useLocale();
    const [step, setStep] = useState<Step>(endpoint ? "confirm" : "invalid");
    const [hasFailed, setHasFailed] = useState(false);
    const { title, body } = STEP_TEXTS[step];

    async function stop() {
        if (!endpoint) return;
        setHasFailed(false);
        const result = await postCall(endpoint, {});
        if (readProperty(result, "err") === false) setStep("done");
        else setHasFailed(true);
    }

    return (
        <main className="min-h-screen flex items-center justify-center bg-fourth px-4">
            <Card className="max-w-md w-full text-center">
                <CardHeader>
                    <CardTitle className="text-2xl font-bold leading-tight">{title[locale]}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                    <p className="text-sm text-muted-foreground" aria-live="polite">
                        {interpolate(body[locale], { appName: brand.name })}
                    </p>
                    {step === "confirm" ? (
                        <SolidButton onClick={stop}>{texts.stopButton[locale]}</SolidButton>
                    ) : (
                        // A route that redirects, not a page: needs a full load
                        // eslint-disable-next-line @next/next/no-html-link-for-pages
                        <a className="text-sm text-link hover:underline" href="/dashboard/settings">
                            {texts.openSettings[locale]}
                        </a>
                    )}
                    {hasFailed && (
                        <p role="alert" className="text-sm text-red-500">
                            {texts.tryAgain[locale]}
                        </p>
                    )}
                </CardContent>
            </Card>
        </main>
    );
}
