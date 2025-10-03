import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { addItemToDb, checkIfItemExistsOnDb } from "@moix197/db/server/crud";
import { checkDateIsAfterToday } from "@moix197/validation";
import { updateItemFromDb } from "@moix197/db";
import { hashToken } from "@moix197/helpers/src/utils";

const REALTIME_URL = process.env.REALTIME_URL!;
const WS_SECRET = process.env.WS_SECRET!;

interface CreateRequestBody {
    category: string;
    data: Record<string, unknown>;
    token: string;
    tenantId: string;
}

interface CreateResponse {
    err?: boolean;
    message: string;
    value: {
        _id?: string;
        [key: string]: unknown;
    };
}

async function accepInvite(req: Request): Promise<CreateResponse> {
    const body = (await req.json()) as CreateRequestBody;
    const { token, tenantId } = body;

    const { userToken } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        category: "invites",
        secret: process.env.NEXTAUTH_SECRET!,
        data: { tenantId: tenantId },
    });

    const tokenHash = hashToken(token);

    const inviteItem = await checkIfItemExistsOnDb({
        category: "invites",
        data: {
            tokenHash,
            tenantId,
            account: userToken.account,
            status: "pending",
        },
        models: basicModels,
        populate: {
            path: "tenantId",
        },
    });

    if (!checkDateIsAfterToday(inviteItem.expiresAt)) {
        throw new Error("The invitation is expired");
    }

    const userTenantResult = await addItemToDb({
        category: "userTenants",
        data: {
            userId: userToken.id,
            tenantId: inviteItem?.tenantId?._id,
            role: inviteItem.role,
            display: { email: inviteItem.account, name: userToken.name },
            status: "active",
        },
        models: basicModels,
    });
    //TODO ADD OPTION TO REJECT THE WORKSPACE INVITATION

    // Broadcast userTenant creation to realtime server
    const webhookTenantId = inviteItem?.tenantId?._id?.toString();

    const resp = await fetch(`${REALTIME_URL}/broadcast`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-ws-secret": WS_SECRET,
        },
        body: JSON.stringify({
            tenantId: webhookTenantId,
            event: "category:itemCreated",
            payload: {
                tenantId: webhookTenantId,
                category: "tenants",
                id: userTenantResult._id?.toString(),
                item: userTenantResult,
                createdAt: new Date().toISOString(),
            },
        }),
    });

    if (!resp.ok) {
        const text = await resp.text().catch(() => "");
        console.error("[RT] broadcast failed:", resp.status, text);
    }

    await updateItemFromDb({
        id: inviteItem?._id,
        category: "invites",
        data: { status: "used" },
        models: basicModels,
    });

    return {
        message: `You have sucessfully joined the ${
            inviteItem?.tenantId?.name || ""
        } workspace`,
        value: {
            tenantSlug: inviteItem?.tenantId?.slug,
            tenantId: inviteItem?.tenantId?._id?.toString(),
        },
    };
}

export const POST = apiHandler({ POST: accepInvite });
