/**
 * Payment Contact Helper - designed to be hook-compatible
 *
 * Current: Called directly from payment routes
 * Future: Can be wrapped in custom hook for config-driven payments:
 *   { type: "payment:findOrCreateContact", params: {...} }
 *
 * @package @moix197/payments
 */

import { getDataFromDb, addItemToDb } from "@moix197/db/server";
import type { ContactDoc, DbId, ModelRegistry } from "../documents";

export interface FindOrCreateContactParams {
    tenantId: string;
    /** The caller's tenant membership (B2C). */
    userTenant?: { _id: DbId } | null;
    /** Identity claims of the signed-in user, used to auto-create the contact. */
    userToken?: { name?: string | null; email?: string | null } | null;
    contactId?: string; // For B2B admin flow
    models: ModelRegistry;
}

/**
 * Find or create a Contact record for payment processing
 *
 * Flow:
 * 1. If contactId provided (B2B) → fetch and validate
 * 2. Else if userTenant provided (B2C) → find by userTenantId
 * 3. If not found → auto-create from userToken
 * 4. Return Contact object
 */
export async function findOrCreatePaymentContact(
    params: FindOrCreateContactParams
): Promise<ContactDoc> {
    const { tenantId, userTenant, userToken, contactId, models } = params;

    // B2B Flow: Admin specifies customer contact
    if (contactId) {
        const contacts: ContactDoc[] = await getDataFromDb({
            category: "contacts",
            data: {
                _id: contactId,
                tenantId: tenantId,
            },
            models,
        });

        const contact = contacts?.[0];
        if (!contact) {
            throw new Error("Specified contact not found or not accessible");
        }

        return contact;
    }

    // B2C Flow: Find existing contact linked to user's account
    if (userTenant) {
        const existingContacts: ContactDoc[] = await getDataFromDb({
            category: "contacts",
            data: {
                tenantId: tenantId,
                userTenantId: userTenant._id,
            },
            models,
        });

        const existingContact = existingContacts?.[0];
        if (existingContact) {
            return existingContact;
        }
    }

    // Auto-create Contact from user's account (B2C self-service)
    if (!userToken) {
        throw new Error(
            "Cannot create contact: missing user authentication data"
        );
    }

    const newContact: ContactDoc = await addItemToDb({
        category: "contacts",
        data: {
            tenantId: tenantId,
            userTenantId: userTenant?._id || null,
            displayName: userToken.name || userToken.email,
            email: userToken.email,
            kind: "person",
            roles: ["customer"],
            defaultCurrency: "USD",
            status: "active",
        },
        models,
    });

    return newContact;
}
