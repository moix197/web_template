/**
 * GET /api/payments/merchant-accounts/connect
 *
 * Validates credentials for a disconnected merchant account against the payment
 * provider and marks it `"connected"` on success.
 *
 * Auth: inline `requireUserWithRole` scoped to system owner (merchantAccounts are
 * system-tenant data). The caller's `tenantId` is used only for the auth lookup;
 * ALL DB queries use `systemTenantId`: the system tenant id (requireSystemTenantId).
 *
 * Mechanism: `useCustomActionHandler` `backendAction` branch issues a plain GET
 * with query params — no POST path is available via this mechanism. The only
 * mutation is a single `updateItemFromDb` after a successful provider validation.
 * The idempotency guard (already-connected → no-op return) prevents duplicate
 * provider calls on repeat GET requests.
 *
 * RBAC: `system.owner` has `merchantAccounts:*` with no `fieldPermissions` restriction
 * on `merchantAccounts` (verified via `get_rbac` in Phase 6). No registry change needed.
 */
import { requireSystemTenantId } from "@/lib/systemTenant";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import {
    validateMerchantAccountCredentials,
    type MerchantAccountDoc,
    type PaymentProviderName,
} from "@moix197/payments/server";
import { ConnectionStatusValues, applyConnectionResult } from "@moix197/helpers";

// Typed constants — no raw strings
const CONNECTED = ConnectionStatusValues[0]; // "connected"

/** `merchantAccounts` row: `provider` is required and `status` has a schema default. */
type ConnectMerchantAccountRow = MerchantAccountDoc & {
    provider: PaymentProviderName;
    status: string;
};

async function connectMerchantAccount(req: Request): Promise<{ err: boolean; message: string }> {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const callerTenantId = searchParams.get("tenantId");

    if (!id) throw new Error("id is required");
    if (!callerTenantId) throw new Error("tenantId is required");

    // systemTenantId — all merchantAccounts DB queries use this, NOT the caller's tenantId
    const systemTenantId = requireSystemTenantId();

    // Auth: verify caller is a system owner. category MUST be "userTenants" (CLAUDE.md invariant).
    // The caller's tenantId drives the userTenant lookup; systemTenantId drives DB queries below.
    await requireUserWithRole({
        req,
        secret: getSessionSecret(),
        populate: { path: "tenantId" },
        requiredPermissions: ["merchantAccounts:update"],
        allowedSystemRoles: ["owner"],
        models: basicModels,
        action: "update",
        category: "userTenants",
        data: { tenantId: callerTenantId },
    });

    // Fetch the merchant account — always scoped to systemTenantId
    const accounts = await getDataFromDb<ConnectMerchantAccountRow>({
        category: "merchantAccounts",
        data: { _id: id, tenantId: systemTenantId },
        limit: 1,
        models: basicModels,
    });

    if (!accounts || accounts.length === 0) {
        throw new Error("Merchant account not found");
    }

    const account = accounts[0];

    // Idempotency guard: already connected → return success without a provider call
    if (account.status === CONNECTED) {
        return { err: false, message: "Already connected" };
    }

    // Validate credentials with the payment provider
    const validationResult = await validateMerchantAccountCredentials({
        provider: account.provider,
        credentials: account.credentials,
        mode: account.mode ?? "sandbox",
    });

    // Apply state-machine transition (pure — no mutation)
    const { nextStatus, error } = applyConnectionResult(account.status, validationResult);

    if (nextStatus !== CONNECTED) {
        // Provider rejected the credentials — surface message verbatim (apiHandler wraps it)
        throw new Error(error ?? "Credential validation failed");
    }

    // Update status to connected — always use systemTenantId in filterValues to ensure
    // the update only touches the system-tenant's record (CLAUDE.md invariant: no raw Mongoose)
    await updateItemFromDb({
        category: "merchantAccounts",
        id,
        data: { status: CONNECTED },
        filterValues: { tenantId: systemTenantId },
        models: basicModels,
    });

    return { err: false, message: "Connected successfully" };
}

export const GET = apiHandler({ GET: connectMerchantAccount });
