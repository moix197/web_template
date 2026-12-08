"use client";

/**
 * Pairing code shown by the installed app while a system-browser bridge is
 * open: the user types it on the browser confirm page. Display only.
 */
import { uiStrings, useLocale } from "@moix197/i18n";

/** "ABCDEFGH" → "ABCD-EFGH" (the confirm page ignores the dash). */
function formatPairingCode(code: string): string {
    return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function PwaPairingCode({ code }: { code: string }) {
    const { locale } = useLocale();
    const formatted = formatPairingCode(code);
    const [before, after] = uiStrings.auth.pwaBridgeShowCode[locale].split("{{code}}");
    return (
        <div className="mt-3 text-center space-y-1" aria-live="polite">
            <p className="text-sm">
                {before}
                <span className="font-mono text-lg font-semibold tracking-widest">{formatted}</span>
                {after ?? ""}
            </p>
            <p className="text-xs text-muted-foreground">{uiStrings.auth.pwaBridgeNeverShareCode[locale]}</p>
        </div>
    );
}
