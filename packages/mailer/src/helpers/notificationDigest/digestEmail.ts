import { escapeHtml, escapeHtmlUrl } from "@moix197/helpers/src/escapeHtml";
import { interpolate, translateString, uiStrings } from "@moix197/i18n";
import { getMailConfig } from "../../config";
import { buildBrandedEmail, EmailBlocks } from "../../emailTemplates";
import type { DigestItem, DigestWorkspace, NotificationDigest } from "./types";

const texts = uiStrings.dailySummary;

const TYPE_COLORS: Readonly<Record<string, string>> = {
    success: "#10b981",
    error: "#ef4444",
    warning: "#f59e0b",
    info: "#3b82f6",
};
const MAX_MESSAGE_LENGTH = 300;

function shorten(text: string): string {
    return text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH).trimEnd()}…` : text;
}

function renderItem({ title, message, type = "", url }: DigestItem, viewLabel: string): string {
    return `
        <div style="padding: 12px; border-left: 3px solid ${TYPE_COLORS[type] ?? TYPE_COLORS.info}; background: #f9fafb; margin-bottom: 8px;">
            <div style="font-weight: 600; color: #111827; margin-bottom: 4px;">${escapeHtml(title)}</div>
            <div style="color: #6b7280; font-size: 14px; margin-bottom: 8px;">${escapeHtml(shorten(message))}</div>
            <a href="${escapeHtmlUrl(url)}" style="color: ${getMailConfig().accentColor}; text-decoration: none; font-weight: 500;">${escapeHtml(viewLabel)} &rarr;</a>
        </div>
    `;
}

function renderWorkspace({ name, url, items }: DigestWorkspace, viewLabel: string): string {
    return `
        <h3 style="margin: 24px 0 12px 0; font-size: 16px; font-weight: 600;">
            <a href="${escapeHtmlUrl(url)}" style="color: #111827; text-decoration: none;">${escapeHtml(name)}</a>
        </h3>
        ${items.map((item) => renderItem(item, viewLabel)).join("")}
    `;
}

interface DigestEmail {
    subject: string;
    html: string;
    headers: Record<string, string>;
}

/** One person's summary, in their language and the app's brand. */
export function buildNotificationDigestEmail(digest: NotificationDigest): DigestEmail {
    const { count, locale, userName, workspaces, settingsUrl, unsubscribe } = digest;
    const { appName, accentColor } = getMailConfig();
    const text = (key: keyof typeof texts, vars: Record<string, unknown> = {}) =>
        interpolate(translateString(texts[key], locale), { appName, count, ...vars });

    const subject = text(count === 1 ? "subjectOne" : "subjectMany");
    const remaining = count - workspaces.reduce((shown, workspace) => shown + workspace.items.length, 0);
    const content = [
        EmailBlocks.heading(text("title"), text(count === 1 ? "greetingOne" : "greetingMany", { userName })),
        ...workspaces.map((workspace) => renderWorkspace(workspace, text("view"))),
        remaining > 0 ? EmailBlocks.paragraph(text(remaining === 1 ? "moreOne" : "moreMany", { count: remaining })) : "",
        EmailBlocks.button(text("open"), digest.url),
    ].join("");

    const html = buildBrandedEmail(content, {
        appName,
        brandColor: accentColor,
        lang: locale,
        showFooterLinks: false,
        footerText: `© ${new Date().getFullYear()} ${appName}`,
        reasonText: text("reason"),
        reasonLinks: [
            { label: text("unsubscribe"), url: unsubscribe.page },
            { label: text("settings"), url: settingsUrl },
        ],
    });
    // Mail programs show their own unsubscribe button for these
    const headers = {
        "List-Unsubscribe": `<${unsubscribe.oneClick}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    };
    return { subject, html, headers };
}
