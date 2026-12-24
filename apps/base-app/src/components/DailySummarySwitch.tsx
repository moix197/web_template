"use client";

import { useEffect, useId, useState } from "react";
import { getCall, postCall, Switch } from "@moix197/base-ui";
import { readProperty } from "@moix197/helpers";
import { uiStrings, useLocale } from "@moix197/i18n";
import { useNotificationActions } from "@moix197/notifications";

const ENDPOINT = "/api/account/daily-summary";
const texts = uiStrings.dailySummary;

interface Choice {
    enabled: boolean;
    isSending: boolean;
}

/** The stored choice from an answer of the endpoint, or null when it failed. */
function toChoice(answer: unknown): Choice | null {
    const enabled = readProperty(answer, "enabled");
    if (readProperty(answer, "err") !== false || typeof enabled !== "boolean") return null;
    return { enabled, isSending: readProperty(answer, "isSending") === true };
}

/**
 * Turns the person's own daily summary email on or off, for all their
 * workspaces. Shows only what the server has stored: no position until it is
 * known, and the old one when saving fails.
 */
export function DailySummarySwitch() {
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const id = useId();
    const [choice, setChoice] = useState<Choice | null>(null);
    const [isBusy, setIsBusy] = useState(true);

    useEffect(() => {
        let isCurrent = true;
        void getCall(ENDPOINT).then((answer) => {
            if (!isCurrent) return;
            setChoice(toChoice(answer));
            setIsBusy(false);
        });
        return () => {
            isCurrent = false;
        };
    }, []);

    async function save(enabled: boolean) {
        setIsBusy(true);
        const saved = toChoice(await postCall(ENDPOINT, { enabled }));
        if (saved) setChoice(saved);
        else showNotification({ err: true, message: texts.notSaved[locale] });
        setIsBusy(false);
    }

    return (
        <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
                <label htmlFor={id} className="text-sm font-medium">
                    {texts.switchLabel[locale]}
                </label>
                <p id={`${id}-hint`} className="text-sm text-muted-foreground">
                    {texts.switchHint[locale]}
                </p>
                {choice?.isSending === false && <p className="text-sm text-muted-foreground">{texts.notSending[locale]}</p>}
                {!choice && !isBusy && (
                    <p role="alert" className="text-sm text-red-500">
                        {texts.notLoaded[locale]}
                    </p>
                )}
            </div>
            {choice && (
                <Switch id={id} aria-describedby={`${id}-hint`} checked={choice.enabled} disabled={isBusy} onCheckedChange={save} />
            )}
        </div>
    );
}
