import { UserFacingError } from "@moix197/next-server";
import { ensurePaymentIndexes, PaymentIndexesUnavailableError } from "@moix197/payments/server";
import { basicModels } from "@/data/models/models";

/**
 * Awaited by payment routes BEFORE any provider call that can charge the buyer
 * (capture, order / subscription creation): while the payment unique indexes
 * are unavailable the charge could not be recorded safely, so the request
 * answers 503 and nothing is charged.
 */
export async function requirePaymentIndexes(): Promise<void> {
    try {
        await ensurePaymentIndexes(basicModels);
    } catch (error) {
        if (!(error instanceof PaymentIndexesUnavailableError)) throw error;
        throw new UserFacingError({ key: "errors.connectionError", statusCode: 503 });
    }
}
