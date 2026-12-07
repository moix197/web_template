import { getByPath } from "@moix197/helpers";
import { logger } from "@moix197/observability/server";
// Import backend-only helpers from server-helpers package
import { resolveRecipients, RecipientsConfig } from "@moix197/server-helpers";
import { EmailConfig } from "./emailHelpers";
import { sendEmails, EmailSendingStrategy } from "./sendEmails";
import { getErrorMessage } from "./errorMessage";

/**
 * Email hook parameters
 */
export interface EmailHookParams {
    recipients: RecipientsConfig;
    email: EmailConfig;
    sendingStrategy?: EmailSendingStrategy;
    /** Hook condition; checked here by `equals` only (an `exists` condition compares to undefined). */
    condition?: {
        path: string;
        equals?: unknown;
    };
    triggerFields?: readonly string[];
    itemData: Record<string, unknown>;
    changedFields?: string[];
    user?: unknown;
    models?: Record<string, unknown>;
}

/**
 * Email hook result
 */
export interface EmailHookResult {
    success: boolean;
    emailsSent: number;
    errors?: string[];
}

/**
 * Handle email hook from lifecycle hooks
 * Called by addValuesFromConfig.ts when type="sendEmail"
 */
export async function handleEmailHook(
    params: EmailHookParams
): Promise<EmailHookResult> {
    const {
        recipients,
        email,
        sendingStrategy,
        condition,
        triggerFields,
        itemData,
        changedFields,
        user,
        models,
    } = params;

    const result: EmailHookResult = {
        success: true,
        emailsSent: 0,
        errors: [],
    };

    try {
        // Check optional condition
        if (condition) {
            const fieldValue = getByPath(itemData, condition.path);
            if (fieldValue !== condition.equals) {
                logger.debug(
                    `[handleEmailHook] Condition not met: ${condition.path} !== ${condition.equals}`
                );
                return result; // Skip if condition not met
            }
        }

        // Check triggerFields (for afterUpdate hooks)
        if (triggerFields && Array.isArray(triggerFields)) {
            if (
                !changedFields ||
                !triggerFields.some((field: string) =>
                    changedFields.includes(field)
                )
            ) {
                logger.debug(
                    `[handleEmailHook] Trigger fields not changed: ${triggerFields.join(
                        ", "
                    )}`
                );
                return result; // Skip if none of the trigger fields changed
            }
        }

        // Resolve recipient IDs using generic helper
        const recipientIds = await resolveRecipients(
            recipients,
            itemData,
            user,
            models
        );

        if (!recipientIds || recipientIds.length === 0) {
            logger.warn("[handleEmailHook] No recipients found.");
            return result;
        }

        // Convert recipient IDs to strings for sendEmails utility
        const recipientStrings = recipientIds.map((id) => id.toString());

        // Use the reusable sendEmails utility
        const sendResult = await sendEmails({
            recipients: recipientStrings,
            subject: email.subject,
            body: email.body,
            template: email.template || "custom",
            templateData: email.templateData,
            strategy: sendingStrategy || "auto",
            itemData,
            models,
            useBrandedTemplate: email.useBrandedTemplate,
            brandingOptions: email.brandingOptions,
        });

        // Map result to hook result format
        result.emailsSent = sendResult.sent;
        result.success = sendResult.failed === 0;
        result.errors = sendResult.errors.map((e) => e.error);

        return result;
    } catch (error) {
        logger.error("[handleEmailHook] Error processing email hook", { error: String(error) });
        return {
            success: false,
            emailsSent: result.emailsSent,
            errors: [getErrorMessage(error)],
        };
    }
}
