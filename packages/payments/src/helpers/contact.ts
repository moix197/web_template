/**
 * Payment Contact Helper - designed to be hook-compatible
 *
 * Current: Called directly from payment routes
 * Future: Can be wrapped in custom hook for config-driven payments:
 *   { type: "payment:findOrCreateContact", params: {...} }
 *
 * @package @moix197/payments
 */

import { createHmac } from "crypto";
import { getDataFromDb, addItemToDb, isDuplicateKeyError } from "@moix197/db/server";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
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
    const findOwnContact = async (): Promise<ContactDoc | undefined> => {
        if (!userTenant) return undefined;
        const contacts: ContactDoc[] = await getDataFromDb({
            category: "contacts",
            data: {
                tenantId: tenantId,
                userTenantId: userTenant._id,
            },
            sort: { createdAt: 1, _id: 1 },
            models,
        });
        return contacts?.[0];
    };
    const existingContact = await findOwnContact();
    if (existingContact) return existingContact;

    // Auto-create Contact from user's account (B2C self-service)
    if (!userToken) {
        throw new Error(
            "Cannot create contact: missing user authentication data"
        );
    }

    const insertContact = (id?: string): Promise<ContactDoc> => addItemToDb({
        category: "contacts",
        data: {
            ...(id ? { _id: id } : {}),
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

    if (!userTenant) return insertContact();
    try {
        return await insertContact(memberContactId(tenantId, String(userTenant._id)));
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        // Another request of this member was first; or that contact was unlinked from the member since.
        return (await findOwnContact()) ?? insertContact();
    }
}

/**
 * The same id for every request of a member, so that two at once cannot make
 * two contacts: an invoice is unique per contact, and each could be charged.
 * Keyed, because members see contact ids: a plain hash would tell which
 * member a contact belongs to. A changed secret only matters to two requests
 * at that very moment; an existing contact is found by its member.
 */
function memberContactId(tenantId: string, userTenantId: string): string {
    const secret = getSessionSecret();
    if (!secret) throw new Error("No session secret is set");
    return createHmac("sha256", secret).update(`contact:${tenantId}:${userTenantId}`).digest("hex").slice(0, 24);
}
