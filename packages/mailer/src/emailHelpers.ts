import { interpolateString } from "@moix197/helpers";

/**
 * Email configuration interface
 */
export interface EmailConfig {
	template?: "workspaceInvite" | "verification" | "custom";
	subject: string; // Supports {field} interpolation
	body?: string; // HTML with {field} interpolation (for custom template)
	templateData?: Record<string, string>; // For predefined templates
}

/**
 * Send email from hook configuration
 */
export async function sendEmailFromHook(
	recipientEmail: string,
	emailConfig: EmailConfig,
	itemData: Record<string, any>,
	mailerFunctions: any
): Promise<{ success: boolean; messageId?: string; error?: string }> {
	try {
		// Interpolate subject
		const subject = interpolateString(emailConfig.subject, itemData);

		if (emailConfig.template === "workspaceInvite") {
			// Use predefined workspace invite template
			const workspaceName = emailConfig.templateData?.workspaceName
				? interpolateString(
						emailConfig.templateData.workspaceName,
						itemData
				  )
				: "Workspace";
			const approveUrl = emailConfig.templateData?.approveUrl
				? interpolateString(emailConfig.templateData.approveUrl, itemData)
				: "";

			const result = await mailerFunctions.sendWorkspaceInviteEmail({
				to: recipientEmail,
				workspaceName,
				approveUrl,
			});

			return {
				success: true,
				messageId: result.messageId,
			};
		} else if (emailConfig.template === "verification") {
			// Use predefined verification/magic link template
			const magicLink = emailConfig.templateData?.magicLink
				? interpolateString(emailConfig.templateData.magicLink, itemData)
				: "";
			const appName = emailConfig.templateData?.appName
				? interpolateString(emailConfig.templateData.appName, itemData)
				: "Timioo";

			const result = await mailerFunctions.sendVerificationEmail({
				to: recipientEmail,
				magicLink,
				appName,
			});

			return {
				success: true,
				messageId: result.messageId,
			};
		} else {
			// Use custom template (default)
			if (!emailConfig.body) {
				return {
					success: false,
					error: "Custom template requires 'body' field",
				};
			}

			// Interpolate HTML body
			const html = interpolateString(emailConfig.body, itemData);

			const result = await mailerFunctions.sendCustomEmail({
				to: recipientEmail,
				subject,
				html,
			});

			return {
				success: true,
				messageId: result.messageId,
			};
		}
	} catch (error: any) {
		console.error("[sendEmailFromHook] Error sending email:", error);
		return {
			success: false,
			error: error.message || "Unknown error",
		};
	}
}

/**
 * Create a standard HTML email wrapper for consistent styling
 */
export function wrapEmailHtml(content: string): string {
	return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Email</title>
</head>
<body style="margin:0;padding:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.6;color:#374151;background-color:#f3f4f6;">
    <div style="max-width:600px;margin:0 auto;background-color:#ffffff;">
        <div style="padding:32px 24px;">
            ${content}
        </div>
        <div style="padding:16px 24px;background-color:#f9fafb;border-top:1px solid #e5e7eb;text-align:center;">
            <p style="margin:0;color:#6b7280;font-size:12px;">
                This is an automated message. Please do not reply to this email.
            </p>
        </div>
    </div>
</body>
</html>
	`.trim();
}
