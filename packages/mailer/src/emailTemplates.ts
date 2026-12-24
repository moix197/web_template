/**
 * Branded Email Template Builder
 *
 * Provides consistent email templates with branded header/footer
 * using system configuration from environment variables.
 *
 * Every text argument is HTML-escaped. To insert trusted rich text use
 * `EmailBlocks.html()`, which runs it through `sanitizeRichTextHtml`.
 */

import { escapeHtml, escapeHtmlUrl } from "@moix197/helpers/src/escapeHtml";
import { sanitizeRichTextHtml } from "@moix197/helpers/src/sanitizeHtml";
import { getMailConfig } from "./config";

/** Only 6-digit hex colors are accepted (adjustBrightness parses them). */
function safeBrandColor(color?: string): string {
    return color && /^#[0-9a-f]{6}$/i.test(color) ? color : getMailConfig().accentColor;
}

/**
 * Build a branded email with header, footer, and content
 *
 * @param content - HTML content to wrap in branded template (trusted: built by
 *   the caller from escaped/sanitized parts)
 * @param options - Optional customization options
 * @returns Complete HTML email with branding
 *
 * @example
 * ```typescript
 * const email = buildBrandedEmail(`
 *   <h2>New Task Available</h2>
 *   <p>Check out this new task: <strong>Edit Wedding Video</strong></p>
 * `);
 * ```
 */
export function buildBrandedEmail(
    content: string,
    options?: {
        /** Custom app name (defaults to env SYSTEM_TENANT_NAME, then the mail config) */
        appName?: string;
        /** Primary brand color (hex) */
        brandColor?: string;
        /** Show footer links (Privacy, Terms, etc.) */
        showFooterLinks?: boolean;
        /** Custom footer text */
        footerText?: string;
        /** Language of the texts (defaults to "en") */
        lang?: string;
        /** Why the person gets this email (defaults to an English line naming the app) */
        reasonText?: string;
        /** Links under that line, e.g. to unsubscribe */
        reasonLinks?: readonly { label: string; url: string }[];
    }
): string {
    const rawAppName = options?.appName || process.env.SYSTEM_TENANT_NAME || getMailConfig().appName;
    const appName = escapeHtml(rawAppName);
    const brandColor = safeBrandColor(options?.brandColor);
    const showFooterLinks = options?.showFooterLinks ?? true;
    const footerText = escapeHtml(
        options?.footerText || `© ${new Date().getFullYear()} ${rawAppName}. All rights reserved.`,
    );
    const lang = escapeHtml(options?.lang || "en");
    const reasonText = options?.reasonText
        ? escapeHtml(options.reasonText)
        : `You're receiving this email because you're part of ${appName}.`;
    const reasonLinks = (options?.reasonLinks ?? [])
        .map(({ label, url }) => `<a href="${escapeHtmlUrl(url)}" style="color: #6b7280; text-decoration: underline;">${escapeHtml(label)}</a>`)
        .join(" &nbsp;•&nbsp; ");

    return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${appName}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f9fafb; line-height: 1.6;">
    <!-- Email Container -->
    <table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #f9fafb;">
        <tr>
            <td style="padding: 40px 20px;">
                <!-- Content Card -->
                <table role="presentation" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05); overflow: hidden;">

                    <!-- Header -->
                    <tr>
                        <td style="background: linear-gradient(135deg, ${brandColor} 0%, ${adjustBrightness(brandColor, -20)} 100%); padding: 32px 40px; text-align: center;">
                            <h1 style="margin: 0; color: #ffffff; font-size: 28px; font-weight: 700; letter-spacing: -0.5px;">
                                ${appName}
                            </h1>
                        </td>
                    </tr>

                    <!-- Main Content -->
                    <tr>
                        <td style="padding: 40px;">
                            ${content}
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #f9fafb; padding: 32px 40px; border-top: 1px solid #e5e7eb;">
                            ${showFooterLinks ? `
                            <table role="presentation" style="width: 100%; margin-bottom: 16px;">
                                <tr>
                                    <td style="text-align: center;">
                                        <a href="${process.env.BASE_URL || '#'}" style="color: ${brandColor}; text-decoration: none; font-size: 14px; margin: 0 12px;">Home</a>
                                        <span style="color: #d1d5db;">•</span>
                                        <a href="${process.env.BASE_URL || '#'}/privacy" style="color: ${brandColor}; text-decoration: none; font-size: 14px; margin: 0 12px;">Privacy</a>
                                        <span style="color: #d1d5db;">•</span>
                                        <a href="${process.env.BASE_URL || '#'}/terms" style="color: ${brandColor}; text-decoration: none; font-size: 14px; margin: 0 12px;">Terms</a>
                                        <span style="color: #d1d5db;">•</span>
                                        <a href="${process.env.BASE_URL || '#'}/support" style="color: ${brandColor}; text-decoration: none; font-size: 14px; margin: 0 12px;">Support</a>
                                    </td>
                                </tr>
                            </table>
                            ` : ''}
                            <p style="margin: 0; color: #6b7280; font-size: 13px; text-align: center; line-height: 1.5;">
                                ${footerText}
                            </p>
                            <p style="margin: 8px 0 0 0; color: #9ca3af; font-size: 12px; text-align: center;">
                                ${reasonText}
                            </p>
                            ${reasonLinks ? `<p style="margin: 8px 0 0 0; color: #9ca3af; font-size: 12px; text-align: center;">${reasonLinks}</p>` : ""}
                        </td>
                    </tr>

                </table>
            </td>
        </tr>
    </table>
</body>
</html>
    `.trim();
}

/**
 * Adjust brightness of a hex color
 * @internal
 */
function adjustBrightness(hex: string, percent: number): string {
    // Remove # if present
    hex = hex.replace('#', '');

    // Parse RGB
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);

    // Adjust
    const adjust = (value: number) => {
        const adjusted = value + (value * percent / 100);
        return Math.max(0, Math.min(255, Math.round(adjusted)));
    };

    // Convert back to hex
    const toHex = (value: number) => value.toString(16).padStart(2, '0');

    return `#${toHex(adjust(r))}${toHex(adjust(g))}${toHex(adjust(b))}`;
}

/**
 * Pre-built content blocks for common email patterns
 */
export const EmailBlocks = {
    /**
     * Heading with optional subtitle
     */
    heading: (title: string, subtitle?: string) => `
        <h2 style="margin: 0 0 ${subtitle ? '8px' : '24px'} 0; color: #111827; font-size: 24px; font-weight: 700; line-height: 1.3;">
            ${escapeHtml(title)}
        </h2>
        ${subtitle ? `
            <p style="margin: 0 0 24px 0; color: #6b7280; font-size: 16px;">
                ${escapeHtml(subtitle)}
            </p>
        ` : ''}
    `,

    /**
     * Paragraph text (escaped)
     */
    paragraph: (text: string) => `
        <p style="margin: 0 0 16px 0; color: #374151; font-size: 15px; line-height: 1.6;">
            ${escapeHtml(text)}
        </p>
    `,

    /**
     * Paragraph with trusted rich text. The HTML is sanitized with
     * sanitizeRichTextHtml, so only the rich-text allow-list survives.
     */
    html: (html: string) => `
        <p style="margin: 0 0 16px 0; color: #374151; font-size: 15px; line-height: 1.6;">
            ${sanitizeRichTextHtml(html)}
        </p>
    `,

    /**
     * Highlighted box (info, warning, success)
     */
    infoBox: (text: string, type: 'info' | 'warning' | 'success' = 'info') => {
        const colors = {
            info: { bg: '#eff6ff', border: '#3b82f6', text: '#1e40af' },
            warning: { bg: '#fef3c7', border: '#f59e0b', text: '#92400e' },
            success: { bg: '#d1fae5', border: '#10b981', text: '#065f46' },
        };
        const color = colors[type];

        return `
            <div style="background-color: ${color.bg}; border-left: 4px solid ${color.border}; padding: 16px; margin: 24px 0; border-radius: 6px;">
                <p style="margin: 0; color: ${color.text}; font-size: 14px; line-height: 1.5;">
                    ${escapeHtml(text)}
                </p>
            </div>
        `;
    },

    /**
     * Call-to-action button
     */
    button: (text: string, url: string, options?: { color?: string; fullWidth?: boolean }) => {
        const color = safeBrandColor(options?.color);
        const width = options?.fullWidth ? 'display: block; width: 100%;' : 'display: inline-block;';

        return `
            <div style="margin: 32px 0; text-align: center;">
                <a href="${escapeHtmlUrl(url)}" style="${width} padding: 14px 32px; background-color: ${color}; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1); transition: background-color 0.2s;">
                    ${escapeHtml(text)}
                </a>
            </div>
        `;
    },

    /**
     * Detail list (key-value pairs)
     */
    detailList: (items: Array<{ label: string; value: string }>) => `
        <table role="presentation" style="width: 100%; margin: 24px 0; border-collapse: collapse;">
            ${items.map(item => `
                <tr>
                    <td style="padding: 10px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px; width: 40%;">
                        ${escapeHtml(item.label)}
                    </td>
                    <td style="padding: 10px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                        ${escapeHtml(item.value)}
                    </td>
                </tr>
            `).join('')}
        </table>
    `,

    /**
     * Horizontal divider
     */
    divider: () => `
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 32px 0;" />
    `,

    /**
     * Spacer
     */
    spacer: (height: number = 24) => `
        <div style="height: ${height}px;"></div>
    `,
};

/**
 * Quick email builders for common scenarios
 */
export const QuickEmails = {
    /**
     * Task notification email
     */
    taskNotification: (params: {
        title: string;
        description: string;
        projectTitle?: string;
        dueDate?: string;
        priority?: string;
        actionUrl: string;
        actionLabel?: string;
    }) => {
        const details = [
            ...(params.projectTitle ? [{ label: 'Project', value: params.projectTitle }] : []),
            ...(params.dueDate ? [{ label: 'Due Date', value: params.dueDate }] : []),
            ...(params.priority ? [{ label: 'Priority', value: params.priority }] : []),
        ];

        const content = `
            ${EmailBlocks.heading('New Task Available', 'A new task has been added')}
            ${EmailBlocks.html(`<strong>${escapeHtml(params.title)}</strong>`)}
            ${params.description ? EmailBlocks.paragraph(params.description) : ''}
            ${details.length > 0 ? EmailBlocks.detailList(details) : ''}
            ${EmailBlocks.button(params.actionLabel || 'View Task', params.actionUrl)}
        `;

        return buildBrandedEmail(content);
    },

    /**
     * Application status email (accepted/declined)
     */
    applicationStatus: (params: {
        status: 'accepted' | 'declined';
        itemTitle: string;
        itemType: string;
        actionUrl?: string;
    }) => {
        const isAccepted = params.status === 'accepted';
        const content = `
            ${EmailBlocks.heading(
                isAccepted ? 'Application Accepted! 🎉' : 'Application Update',
                isAccepted
                    ? `Your application has been approved`
                    : `Thank you for your interest`
            )}
            ${EmailBlocks.html(
                isAccepted
                    ? `Good news! Your application to <strong>${escapeHtml(params.itemTitle)}</strong> has been accepted.`
                    : `Your application to <strong>${escapeHtml(params.itemTitle)}</strong> was not accepted at this time.`
            )}
            ${isAccepted && params.actionUrl ? EmailBlocks.button('View Details', params.actionUrl) : ''}
            ${!isAccepted ? EmailBlocks.paragraph(`We encourage you to keep an eye out for other opportunities that match your skills.`) : ''}
        `;

        return buildBrandedEmail(content);
    },
};
