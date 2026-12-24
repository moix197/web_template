/**
 * The merchant account an order belongs to. A workspace can put another app of
 * the provider behind the same account record; the provider then answers "not
 * found" for every older order, which says nothing about its money.
 *
 * @package @moix197/payments
 */
import { createHash } from "crypto";
import type { PaymentProvider } from "../interface";
import type { GetDataFromDb, MerchantAccountDoc, ModelRegistry } from "../documents";
import type { CaptureAccount } from "./captureLookup";
import { initializePaymentProvider } from "./provider";

/** Names the PayPal app behind an account without revealing it; undefined for MercadoPago, which has no orders. */
export function providerAppOf({ provider, mode, credentials }: MerchantAccountDoc): string | undefined {
    const id = credentials?.pp_client_id;
    if (!id) return undefined;
    return createHash("sha256").update(`${provider}:${mode ?? ""}:${id}`).digest("hex").slice(0, 16);
}

/**
 * Client for an order's account, also one disconnected since (its captures can
 * still be looked up). Throws when the account is gone, or when another app is
 * behind it than the one that made the order.
 */
export async function resolveCaptureProvider(
    tenantId: string,
    order: CaptureAccount,
    { getDataFromDb, models }: { getDataFromDb: GetDataFromDb; models: ModelRegistry }
): Promise<PaymentProvider> {
    const accounts = await getDataFromDb<MerchantAccountDoc>({
        category: "merchantAccounts",
        data: { _id: String(order.merchantAccountId), tenantId },
        models,
    });
    const merchantAccount = accounts?.[0];
    if (!merchantAccount) throw new Error("Merchant account not found");
    if (order.providerApp && order.providerApp !== providerAppOf(merchantAccount)) {
        throw new Error("The merchant account now belongs to another app of the provider");
    }
    return initializePaymentProvider({ provider: order.provider, merchantAccount, tenantId });
}
