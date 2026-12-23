"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { uiStrings, useLocale } from "@moix197/i18n";
import { useNotificationActions } from "@moix197/notifications";
import type FormModal from "./FormModal";
import type { FormModalProps } from "./FormModal";

type LazyFormModalProps = FormModalProps & Required<Pick<FormModalProps, "show" | "onClose">>;

/**
 * `FormModal`, downloaded after the page: it brings the whole form and
 * validation stack. Not `next/dynamic`: that throws a failed download into the
 * page's error boundary (losing what the user typed) and never retries it.
 * Here opening the popup tries again, and a failure then closes it with a message.
 */
function LazyFormModal(props: LazyFormModalProps) {
    const { show, onClose } = props;
    const [Loaded, setLoaded] = useState<typeof FormModal | null>(null);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    const handleFailure = useEffectEvent((error: unknown) => {
        console.error("[LazyFormModal] Failed to load the popup:", error);
        if (!show) return; // Early download only: nobody asked for the popup yet
        showNotification({ err: true, message: uiStrings.auth.somethingWentWrongTryAgain[locale] });
        onClose();
    });

    useEffect(() => {
        if (Loaded) return;
        let active = true;
        import("./FormModal").then(
            (module) => active && setLoaded(() => module.default),
            (error: unknown) => active && handleFailure(error),
        );
        return () => {
            active = false;
        };
    }, [Loaded, show]);

    return Loaded ? <Loaded {...props} /> : null;
}

export default LazyFormModal;
