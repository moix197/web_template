import * as nodemailer from "nodemailer";
import { getMailConfig } from "./config";

function getMailer() {
    const { mailUser, mailPassword } = getMailConfig();
    const user = mailUser;
    const pass = mailPassword;

    // SMTP over SSL (Gmail)
    const transporter = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user, pass },
    });

    return transporter;
}

type InviteEmailParams = {
    to: string;
    workspaceName: string;
    approveUrl: string; // link to your app's approve flow
};

async function sendWorkspaceInviteEmail({
    to,
    workspaceName,
    approveUrl,
}: InviteEmailParams) {
    const { mailUser, emailFrom } = getMailConfig();

    const transporter = getMailer();
    const from = mailUser || emailFrom;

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
        subject: `You're invited to join ${workspaceName}`,
        html,
    });

    // Nodemailer returns messageId & server response:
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

export { sendWorkspaceInviteEmail, getMailer };