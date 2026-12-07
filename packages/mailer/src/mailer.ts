import * as nodemailer from "nodemailer";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { getMailConfig } from "./config";

function getMailer() {
    const { awsAccessKeyId, awsSecretAccessKey, awsRegion } = getMailConfig();

    // Create SES client
    const ses = new SESv2Client({
        region: awsRegion,
        credentials: {
            accessKeyId: awsAccessKeyId,
            secretAccessKey: awsSecretAccessKey,
        },
    });

    // Create nodemailer transporter using AWS SES
    const transporter = nodemailer.createTransport({
        SES: { sesClient: ses, SendEmailCommand },
    } as any); // @types/nodemailer predates the SESv2 transport options

    return transporter;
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
    const { emailFrom } = getMailConfig();

    const transporter = getMailer();
    const from = emailFrom;

    const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.5">
      <h2>You've been invited to join <span style="color:#3b82f6">${escapeHtml(
          workspaceName
      )}</span></h2>
      <p>The workspace owner approved your request. Click the button below to join.</p>
      <p>
        <a href="${approveUrl}" style="display:inline-block;padding:10px 16px;border-radius:8px;text-decoration:none;background:#3b82f6;color:white">
          Join workspace
        </a>
      </p>
      <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
      <p style="color:#6b7280;font-size:12px">If the button doesn't work, paste this link in your browser:<br>${approveUrl}</p>
    </div>
  `;

    const info = await transporter.sendMail({
        from,
        to,
        subject: subjectOverride ?? `You're invited to join ${workspaceName}`,
        html: bodyOverride ?? html,
    });

    // Nodemailer returns messageId & server response:
    return { messageId: info.messageId, response: info.response };
}

type VerificationEmailParams = {
    to: string;
    magicLink: string;
    otpCode?: string;
    appName?: string;
};

async function sendVerificationEmail({
    to,
    magicLink,
    otpCode,
    appName = "Timioo",
}: VerificationEmailParams) {
    const { emailFrom } = getMailConfig();

    const transporter = getMailer();
    const from = emailFrom;

    const otpBlock = otpCode
        ? `
      <div style="margin:24px 0;padding:20px;background:#f0f4ff;border-radius:10px;text-align:center">
        <p style="margin:0 0 8px;color:#374151;font-size:14px;font-weight:500">Or enter this code in the app:</p>
        <p style="margin:0;font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#1e40af">${escapeHtml(otpCode)}</p>
      </div>
      `
        : "";

    const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.5">
      <h2>Sign in to <span style="color:#3b82f6">${escapeHtml(appName)}</span></h2>
      <p>Click the button below to sign in to your account. This link will expire in 24 hours.</p>
      <p>
        <a href="${magicLink}" style="display:inline-block;padding:12px 24px;border-radius:8px;text-decoration:none;background:#3b82f6;color:white;font-weight:600">
          Sign in to ${escapeHtml(appName)}
        </a>
      </p>
      ${otpBlock}
      <hr style="border:none;border-top:1px solid #eee;margin:16px 0"/>
      <p style="color:#6b7280;font-size:12px">If the button doesn't work, paste this link in your browser:<br>${magicLink}</p>
      <p style="color:#6b7280;font-size:12px;margin-top:16px">If you didn't request this email, you can safely ignore it.</p>
    </div>
  `;

    const info = await transporter.sendMail({
        from,
        to,
        subject: `Sign in to ${appName}`,
        html,
    });

    return { messageId: info.messageId, response: info.response };
}

type CustomEmailParams = {
    to: string;
    subject: string;
    html: string;
};

async function sendCustomEmail({
    to,
    subject,
    html,
}: CustomEmailParams) {
    const { emailFrom } = getMailConfig();

    const transporter = getMailer();
    const from = emailFrom;

    const info = await transporter.sendMail({
        from,
        to,
        subject,
        html,
    });

    return { messageId: info.messageId, response: info.response };
}

// very small HTML escaper for safety in templates
function escapeHtml(s: string) {
    return s.replace(
        /[&<>"']/g,
        (m) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            }[m]!)
    );
}

export {
    sendWorkspaceInviteEmail,
    sendVerificationEmail,
    sendCustomEmail,
    getMailer,
};