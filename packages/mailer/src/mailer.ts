import type * as nodemailer from "nodemailer";
import { escapeHtml, escapeHtmlUrl } from "@moix197/helpers/src/escapeHtml";
import { getMailConfig } from "./config";
import { createTransport, resolveTransportKind, type TransportOptions } from "./transport";

/** SES or SMTP per the stored config; throws "not configured" at send time only. */
function getMailer(options?: TransportOptions) {
    return createTransport(getMailConfig(), options);
}

/** Sends one message and always closes the per-send transport (no socket outlives the call). */
async function deliverMail(message: nodemailer.SendMailOptions, options?: TransportOptions) {
    const transporter = getMailer(options);
    try {
        const info = await transporter.sendMail(message);
        return { messageId: info.messageId, response: info.response };
    } finally {
        transporter.close();
    }
}

/**
 * Throws when no mail can go out now: bad settings, or an SMTP server that
 * can't be reached, trusted or logged in to. Sends nothing. SES has no such
 * check, so only its settings are looked at.
 */
async function verifyMailer(): Promise<void> {
    const transporter = getMailer();
    try {
        if (resolveTransportKind(getMailConfig()) === "smtp") await transporter.verify();
    } finally {
        transporter.close();
    }
}

type InviteEmailParams = {
    to: string;
    workspaceName: string;
    approveUrl: string; // link to your app's approve flow
    subject?: string;  // optional override
    body?: string;     // optional override (HTML)
};

async function sendWorkspaceInviteEmail({
    to,
    workspaceName,
    approveUrl,
    subject: subjectOverride,
    body: bodyOverride,
}: InviteEmailParams) {
    const { emailFrom, accentColor } = getMailConfig();

    const from = emailFrom;

    const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.5">
      <h2>You've been invited to join <span style="color:${accentColor}">${escapeHtml(
          workspaceName
      )}</span></h2>
      <p>The workspace owner approved your request. Click the button below to join.</p>
      <p>
        <a href="${escapeHtmlUrl(approveUrl)}" style="display:inline-block;padding:10px 16px;border-radius:8px;text-decoration:none;background:${accentColor};color:white">
          Join workspace
        </a>
      </p>
      <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
      <p style="color:#6b7280;font-size:12px">If the button doesn't work, paste this link in your browser:<br>${escapeHtml(approveUrl)}</p>
    </div>
  `;

    return deliverMail({
        from,
        to,
        subject: subjectOverride ?? `You're invited to join ${workspaceName}`,
        html: bodyOverride ?? html,
    });
}

type VerificationEmailParams = {
    to: string;
    magicLink: string;
    otpCode?: string;
    /** Real lifetime of the link and code (`resolveMagicLinkTtlMs`); without it the mail names none. */
    expiresInMinutes?: number;
    appName?: string;
};

async function sendVerificationEmail({
    to,
    magicLink,
    otpCode,
    expiresInMinutes,
    appName = getMailConfig().appName,
}: VerificationEmailParams) {
    const { emailFrom, accentColor } = getMailConfig();

    const from = emailFrom;

    const otpBlock = otpCode
        ? `
      <div style="margin:24px 0;padding:20px;background:#f0f4ff;border-radius:10px;text-align:center">
        <p style="margin:0 0 8px;color:#374151;font-size:14px;font-weight:500">Or enter this code in the app:</p>
        <p style="margin:0;font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#1e40af">${escapeHtml(otpCode)}</p>
      </div>
      `
        : "";

    const lifetime = expiresInMinutes ? ` This link will expire in ${expiresInMinutes} minutes.` : "";

    const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.5">
      <h2>Sign in to <span style="color:${accentColor}">${escapeHtml(appName)}</span></h2>
      <p>Click the button below to sign in to your account.${lifetime}</p>
      <p>
        <a href="${escapeHtmlUrl(magicLink)}" style="display:inline-block;padding:12px 24px;border-radius:8px;text-decoration:none;background:${accentColor};color:white;font-weight:600">
          Sign in to ${escapeHtml(appName)}
        </a>
      </p>
      ${otpBlock}
      <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
      <p style="color:#6b7280;font-size:12px">If the button doesn't work, paste this link in your browser:<br>${escapeHtml(magicLink)}</p>
      <p style="color:#6b7280;font-size:12px;margin-top:16px">If you didn't request this email, you can safely ignore it.</p>
    </div>
  `;

    return deliverMail({
        from,
        to,
        subject: `Sign in to ${appName}`,
        html,
    });
}

type CustomEmailParams = {
    to: string;
    subject: string;
    html: string;
    /** Extra message headers, e.g. `List-Unsubscribe`. */
    headers?: Record<string, string>;
    /** For a caller that decides itself whether to try again: the mail library must not repeat the send. */
    sendOnce?: boolean;
};

async function sendCustomEmail({
    to,
    subject,
    html,
    headers,
    sendOnce,
}: CustomEmailParams) {
    const { emailFrom } = getMailConfig();

    const from = emailFrom;

    return deliverMail({
        from,
        to,
        subject,
        html,
        ...(headers ? { headers } : {}),
    }, { sendOnce });
}

export {
    sendWorkspaceInviteEmail,
    sendVerificationEmail,
    sendCustomEmail,
    verifyMailer,
    getMailer,
};