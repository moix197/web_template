import { useEffect } from "react";
import type { Locale } from "./context";

/** Says in the page itself which language it is in: screen readers pronounce it, and browsers translate it, accordingly. */
export function useDocumentLanguage(locale: Locale): void {
    useEffect(() => {
        document.documentElement.lang = locale;
    }, [locale]);
}
