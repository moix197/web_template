import { translateString } from "@moix197/i18n";
import { escapeHtml } from "@moix197/helpers/src/escapeHtml";
import { resolveTenantLocaleById } from "@moix197/server-helpers";
import type { DocumentId, GetDataFromDbFn, ModelRegistry, SendEmailsFn } from "../../types";

export interface NotifyDisconnectedDeps {
    getDataFromDb: GetDataFromDbFn;
    sendEmails: SendEmailsFn;
    models: ModelRegistry;
    resolveTenantLocaleById?: typeof resolveTenantLocaleById;
}

const DISCONNECT_CONTENT = {
    subject: {
        en: "Gmail connection disconnected",
        es: "Conexión de Gmail desconectada",
    },
    body: {
        en: (email: string) =>
            `<p>Your Gmail account <strong>${email}</strong> has been disconnected from the platform due to an authentication error. Please reconnect it from your dashboard.</p>`,
        es: (email: string) =>
            `<p>Tu cuenta de Gmail <strong>${email}</strong> ha sido desconectada de la plataforma debido a un error de autenticación. Por favor, vuelve a conectarla desde tu panel de control.</p>`,
    },
};

export async function notifyDisconnected(
    tenantId: string,
    email: string,
    deps: NotifyDisconnectedDeps
): Promise<void> {
    try {
        const {
            getDataFromDb,
            sendEmails,
            models,
            resolveTenantLocaleById: resolveLocale = resolveTenantLocaleById,
        } = deps;

        const owners = await getDataFromDb<{ _id: DocumentId }>({
            category: "userTenants",
            data: { tenantId, role: "owner" },
            models,
        });

        if (!owners || owners.length === 0) {
            console.warn(`[notifyDisconnected] No owner found for tenant ${tenantId}`);
            return;
        }

        const ownerUserTenantId = owners[0]._id.toString();

        let locale: string = "en";
        try {
            locale = await resolveLocale(tenantId, { getDataFromDb, models });
        } catch (localeErr) {
            console.warn(`[notifyDisconnected] Could not resolve locale for tenant ${tenantId}, defaulting to "en":`, localeErr);
        }

        const subject = translateString(DISCONNECT_CONTENT.subject, locale);
        const safeEmail = escapeHtml(email);
        const body = DISCONNECT_CONTENT.body[locale as keyof typeof DISCONNECT_CONTENT.body]?.(safeEmail)
            ?? DISCONNECT_CONTENT.body.en(safeEmail);

        await sendEmails({
            recipients: [ownerUserTenantId],
            subject,
            body,
            strategy: "sequential",
            models,
        });
    } catch (err) {
        console.error("[notifyDisconnected] Error:", err);
        // Best-effort notification — do not propagate
    }
}
