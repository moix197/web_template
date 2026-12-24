import { resolveTenantLanguage } from "@moix197/i18n/server";
import { translateString } from "@moix197/i18n";
import { escapeHtml, escapeHtmlUrl } from "@moix197/helpers/src/escapeHtml";
import { getMailConfig } from "../config";

/** Minimal shape required — only the fields we read. */
interface TenantLike {
    language?: string | null;
    name?: string | null;
}

export interface InviteEmailContent {
    subject: string;
    body: string;
}

/**
 * Builds the localized subject and body for a workspace invite email.
 * Pure function — no DB calls, no side effects.
 */
export function buildInviteEmailContent(
    tenant: TenantLike | null | undefined,
    approveUrl: string,
): InviteEmailContent {
    const locale = resolveTenantLanguage(tenant);
    const workspaceName = tenant?.name || "Workspace";
    const safeName = escapeHtml(workspaceName);
    const safeHref = escapeHtmlUrl(approveUrl);
    const { accentColor } = getMailConfig();
    const safeUrlText = escapeHtml(approveUrl);

    const subject = {
        en: `You're invited to join ${workspaceName}`,
        es: `Te invitaron a unirte a ${workspaceName}`,
    };

    const body = {
        en: `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.5"><h2>You've been invited to join <span style="color:${accentColor}">${safeName}</span></h2><p>You have been invited to join the workspace. Click the button below to accept your invitation.</p><p><a href="${safeHref}" style="display:inline-block;padding:10px 16px;border-radius:8px;text-decoration:none;background:${accentColor};color:white">Accept Invitation</a></p><hr style="border:none;border-top:1px solid #eee;margin:16px 0"/><p style="color:#6b7280;font-size:12px">If the button doesn't work, paste this link in your browser:<br>${safeUrlText}</p></div>`,
        es: `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.5"><h2>Has sido invitado a unirte a <span style="color:${accentColor}">${safeName}</span></h2><p>Has sido invitado a unirte al espacio de trabajo. Haz clic en el botón para aceptar tu invitación.</p><p><a href="${safeHref}" style="display:inline-block;padding:10px 16px;border-radius:8px;text-decoration:none;background:${accentColor};color:white">Aceptar Invitación</a></p><hr style="border:none;border-top:1px solid #eee;margin:16px 0"/><p style="color:#6b7280;font-size:12px">Si el botón no funciona, pega este enlace en tu navegador:<br>${safeUrlText}</p></div>`,
    };

    return {
        subject: translateString(subject, locale),
        body: translateString(body, locale),
    };
}
